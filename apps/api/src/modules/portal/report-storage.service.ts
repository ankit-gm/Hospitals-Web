import crypto from 'node:crypto';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../../common/redis/redis.service';

interface EphemeralEntry {
  pdfBase64: string;
  fileName: string;
  expiresAt: number;
}

@Injectable()
export class ReportStorageService {
  private readonly logger = new Logger(ReportStorageService.name);
  private readonly memoryFallback = new Map<string, EphemeralEntry>();

  constructor(
    private readonly configService: ConfigService,
    private readonly redis: RedisService,
  ) {}

  private get signingSecret(): string {
    return this.configService.get<string>('JWT_ACCESS_SECRET', 'dev-access-secret-change-in-prod');
  }

  private get ttlSeconds(): number {
    const raw = Number(this.configService.get<string>('REPORT_SIGNED_URL_TTL_SECONDS', '60'));
    return Number.isFinite(raw) && raw > 0 ? Math.min(raw, 300) : 60;
  }

  private sha256Hex(data: Buffer | string): string {
    return crypto.createHash('sha256').update(data).digest('hex');
  }

  private hmac(key: Buffer | string, data: string): Buffer {
    return crypto.createHmac('sha256', key).update(data).digest();
  }

  /**
   * Builds an AWS S3 / MinIO SigV4 presigned GET or PUT URL without heavy runtime SDKs.
   */
  createS3PresignedUrl(params: {
    method: 'GET' | 'PUT' | 'DELETE';
    objectKey: string;
    expiresSeconds: number;
    now?: Date;
    endpointOverride?: string;
  }): string {
    const endpoint =
      params.endpointOverride ||
      this.configService.get<string>('S3_ENDPOINT', 'http://localhost:9000');
    const bucket = this.configService.get<string>('S3_REPORTS_BUCKET', 'hospital-reports');
    const region = this.configService.get<string>('S3_REGION', 'ap-south-1');
    const accessKey = this.configService.get<string>('S3_ACCESS_KEY', 'minio_dev_admin');
    const secretKey = this.configService.get<string>('S3_SECRET_KEY', 'minio_dev_secret_123');

    const now = params.now ?? new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const parsedEndpoint = new URL(endpoint);
    const canonicalUri = `/${bucket}/${params.objectKey.split('/').map(encodeURIComponent).join('/')}`;
    const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;

    const rawPairs: Array<[string, string]> = [
      ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
      ['X-Amz-Credential', `${accessKey}/${credentialScope}`],
      ['X-Amz-Date', amzDate],
      ['X-Amz-Expires', String(params.expiresSeconds)],
      ['X-Amz-SignedHeaders', 'host'],
    ];
    const queryPairs = rawPairs.sort((a, b) => a[0].localeCompare(b[0]));

    const canonicalQuery = queryPairs
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');

    const canonicalRequest = [
      params.method,
      canonicalUri,
      canonicalQuery,
      `host:${parsedEndpoint.host}\n`,
      'host',
      'UNSIGNED-PAYLOAD',
    ].join('\n');

    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      this.sha256Hex(canonicalRequest),
    ].join('\n');

    const kDate = this.hmac(`AWS4${secretKey}`, dateStamp);
    const kRegion = this.hmac(kDate, region);
    const kService = this.hmac(kRegion, 's3');
    const kSigning = this.hmac(kService, 'aws4_request');
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    return `${parsedEndpoint.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  }

  /**
   * Stores an ephemeral report PDF in S3/MinIO (when available) or opaque short-TTL store
   * and returns a short-expiry URL containing zero PHI.
   */
  async storeEphemeralPdf(params: {
    pdfBuffer: Buffer;
    fileName: string;
    publicBaseUrl: string;
  }): Promise<{ signedUrl: string; expiresInSeconds: number; storageBackend: 's3' | 'ephemeral-bff' }> {
    const ttl = this.ttlSeconds;
    const objectId = crypto.randomUUID();
    const objectKey = `ephemeral/${objectId}.pdf`;
    const storageMode = this.configService.get<string>('REPORT_STORAGE_MODE', 'auto');

    if (storageMode !== 'memory' && process.env.SKIP_DB_CONNECT !== 'true') {
      try {
        const putUrl = this.createS3PresignedUrl({
          method: 'PUT',
          objectKey,
          expiresSeconds: 30,
        });
        const putRes = await fetch(putUrl, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/pdf' },
          body: new Uint8Array(params.pdfBuffer),
          signal: AbortSignal.timeout(2000),
        });
        if (putRes.ok) {
          const publicEndpoint = this.configService.get<string>('S3_PUBLIC_ENDPOINT', '');
          const getUrl = this.createS3PresignedUrl({
            method: 'GET',
            objectKey,
            expiresSeconds: ttl,
            ...(publicEndpoint ? { endpointOverride: publicEndpoint } : {}),
          });
          // Schedule prompt cleanup deletion after short expiry
          const deleteUrl = this.createS3PresignedUrl({
            method: 'DELETE',
            objectKey,
            expiresSeconds: ttl + 30,
          });
          const cleanupTimer = setTimeout(() => {
            void fetch(deleteUrl, { method: 'DELETE' }).catch(() => undefined);
          }, (ttl + 5) * 1000);
          cleanupTimer.unref?.();

          return { signedUrl: getUrl, expiresInSeconds: ttl, storageBackend: 's3' };
        }
        this.logger.warn(
          `S3/MinIO PUT returned HTTP ${putRes.status} (${putRes.statusText}); falling back to BFF store`,
        );
      } catch (err) {
        this.logger.debug(
          `S3/MinIO unavailable locally (${(err as Error)?.message || 'error'}); using ephemeral single-use BFF PDF store`,
        );
      }
    }

    // Ephemeral BFF single-use signed URL (zero PHI in path or query)
    const exp = Math.floor(Date.now() / 1000) + ttl;
    const payload = Buffer.from(JSON.stringify({ id: objectId, exp })).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(payload)
      .digest('base64url');
    const token = `${payload}.${sig}`;

    const entry: EphemeralEntry = {
      pdfBase64: params.pdfBuffer.toString('base64'),
      fileName: params.fileName,
      expiresAt: exp * 1000,
    };

    const redisKey = `ephemeral_pdf:${objectId}`;
    await this.redis.setJson(redisKey, entry, ttl);
    this.memoryFallback.set(objectId, entry);

    return {
      signedUrl: `${params.publicBaseUrl}/portal/reports/ephemeral/${encodeURIComponent(token)}`,
      expiresInSeconds: ttl,
      storageBackend: 'ephemeral-bff',
    };
  }

  /**
   * Validates HMAC token & expiry and promptly deletes the PDF after single-use read.
   */
  async consumeEphemeralPdf(token: string): Promise<{ buffer: Buffer; fileName: string }> {
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new NotFoundException('Invalid report download token');
    }
    const [payload, sig] = parts;
    const expected = crypto
      .createHmac('sha256', this.signingSecret)
      .update(payload)
      .digest('base64url');

    if (
      sig.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
    ) {
      throw new NotFoundException('Invalid report download signature');
    }

    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      id: string;
      exp: number;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (!decoded.id || decoded.exp < nowSec) {
      this.memoryFallback.delete(decoded.id);
      await this.redis.deleteByPrefix(`ephemeral_pdf:${decoded.id}`);
      throw new NotFoundException('Signed report URL has expired');
    }

    const redisKey = `ephemeral_pdf:${decoded.id}`;
    const entry = (await this.redis.getJson<EphemeralEntry>(redisKey)) ?? this.memoryFallback.get(decoded.id);

    // Promptly delete immediately upon access (single-use ephemeral download)
    this.memoryFallback.delete(decoded.id);
    await this.redis.deleteByPrefix(redisKey);

    if (!entry || entry.expiresAt <= Date.now()) {
      throw new NotFoundException('Report already downloaded or expired');
    }

    return {
      buffer: Buffer.from(entry.pdfBase64, 'base64'),
      fileName: entry.fileName,
    };
  }
}
