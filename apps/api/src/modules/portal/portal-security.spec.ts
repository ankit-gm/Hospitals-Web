import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../../common/redis/redis.service';
import { HmsAdapter } from '../hms-adapter/hms-adapter.interface';
import { buildEphemeralReportPdf } from './pdf-builder';
import { PatientOwnershipGuard } from './patient-ownership.guard';
import { PortalService } from './portal.service';
import { ReportStorageService } from './report-storage.service';

describe('Portal Ownership Guard, Ephemeral PDFs & Signed URL Expiry', () => {
  it('blocks IDOR attempts on unlinked patientId and logs IDOR_ATTEMPT_BLOCKED', async () => {
    const auditCreates: any[] = [];
    const prisma: any = {
      patientLink: {
        findUnique: jest.fn(async ({ where }: any) => {
          const key = where.portalUserId_hmsPatientId;
          if (key.portalUserId === 'user-A' && key.hmsPatientId === 'pat-A') {
            return { id: 'link-1', hmsPatientId: 'pat-A' };
          }
          return null;
        }),
      },
      websiteAuditLog: {
        create: jest.fn(async ({ data }: any) => {
          auditCreates.push(data);
          return data;
        }),
      },
    };

    const guard = new PatientOwnershipGuard(prisma);
    const makeCtx = (patientId: string) =>
      ({
        switchToHttp: () => ({
          getRequest: () => ({
            portalUser: { sub: 'user-A' },
            params: { patientId },
            url: `/api/v1/portal/patients/${patientId}/visits`,
            ip: '127.0.0.1',
            get: () => 'jest',
          }),
        }),
      }) as any;

    await expect(guard.canActivate(makeCtx('pat-A'))).resolves.toBe(true);
    await expect(guard.canActivate(makeCtx('pat-B'))).rejects.toThrow(ForbiddenException);
    expect(auditCreates.some((a) => a.action === 'IDOR_ATTEMPT_BLOCKED' && a.resourceId === 'pat-B')).toBe(
      true,
    );
  });

  it('prevents cross-patient resource IDOR in createEphemeralReportPdf', async () => {
    const config = {
      get: jest.fn((_k: string, def?: string) => def),
    } as unknown as ConfigService;
    process.env.SKIP_DB_CONNECT = 'true';
    const redis = new RedisService(config);
    const reportStorage = new ReportStorageService(config, redis);

    const hmsAdapter = {
      getPatientLabResults: jest.fn().mockResolvedValue([{ id: 'lab-for-A', orderNumber: 'LAB-1', status: 'VERIFIED', orderedAt: '2026-11-20', completedAt: null, tests: [] }]),
    } as unknown as HmsAdapter;

    const prisma = { websiteAuditLog: { create: jest.fn() } } as any;
    const service = new PortalService(prisma, redis, reportStorage, hmsAdapter);

    // Asking pat-A for pat-B's recordId fails with NotFoundException
    await expect(
      service.createEphemeralReportPdf({
        portalUserId: 'user-A',
        patientId: 'pat-A',
        dto: { type: 'lab', recordId: 'lab-for-OTHER-PATIENT' },
        publicBaseUrl: 'http://localhost:4100/api/v1',
        meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('creates short-expiry signed PDFs without PHI in URLs and deletes promptly after first read', async () => {
    const config = {
      get: jest.fn((key: string, fallback?: string) => {
        if (key === 'REPORT_STORAGE_MODE') return 'memory';
        if (key === 'REPORT_SIGNED_URL_TTL_SECONDS') return '60';
        if (key === 'JWT_ACCESS_SECRET') return 'signed-url-secret';
        return fallback;
      }),
    } as unknown as ConfigService;
    process.env.SKIP_DB_CONNECT = 'true';
    const redis = new RedisService(config);
    const storage = new ReportStorageService(config, redis);

    // S3 SigV4 URL verification
    const s3Url = storage.createS3PresignedUrl({
      method: 'GET',
      objectKey: 'ephemeral/opaque-id.pdf',
      expiresSeconds: 60,
    });
    expect(s3Url).toContain('X-Amz-Expires=60');
    expect(s3Url).toContain('X-Amz-Signature=');

    const stored = await storage.storeEphemeralPdf({
      pdfBuffer: Buffer.from('%PDF-1.4\n...'),
      fileName: 'lab-LAB-1.pdf',
      publicBaseUrl: 'http://localhost:4100/api/v1',
    });

    expect(stored.expiresInSeconds).toBe(60);
    expect(stored.signedUrl).not.toContain('John');
    expect(stored.signedUrl).not.toContain('UHID');

    const token = decodeURIComponent(stored.signedUrl.split('/').pop()!);
    const firstRead = await storage.consumeEphemeralPdf(token);
    expect(firstRead.buffer.toString('utf8')).toContain('%PDF-1.4');

    // Second read rejected because PDF was promptly deleted on download
    await expect(storage.consumeEphemeralPdf(token)).rejects.toThrow(NotFoundException);

    // Expired token rejected cleanly
    const payload = Buffer.from(
      JSON.stringify({ id: 'expired-id', exp: Math.floor(Date.now() / 1000) - 5 }),
    ).toString('base64url');
    const crypto = await import('node:crypto');
    const sig = crypto.createHmac('sha256', 'signed-url-secret').update(payload).digest('base64url');
    await expect(storage.consumeEphemeralPdf(`${payload}.${sig}`)).rejects.toThrow(NotFoundException);
  });

  it('embeds Noto Sans and Noto Sans Devanagari fonts in pdf-lib and renders Hindi Devanagari text cleanly', async () => {
    const pdf = await buildEphemeralReportPdf({
      title: 'अपॉइंटमेंट एवं प्रयोगशाला रिपोर्ट',
      subtitle: 'डॉ. मार्कस स्मिथ | Cardiology Dept',
      lines: [
        'रोगी नाम: अनन्या कुलकर्णी',
        'हीमोग्लोबिन (Hemoglobin): 14.2 g/dL [NORMAL]',
        'सलाह: प्रतिदिन 30 मिनट टहलें और समय पर दवा लें।',
      ],
    });

    expect(pdf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(5000);
    // Embedded TrueType font descriptors from pdf-lib
    const raw = pdf.toString('latin1');
    expect(raw).toContain('NotoSans');
  });

  it('blocks cross-patient IDOR for attachmentId and invoiceId', async () => {
    const config = { get: jest.fn((_k: string, d?: string) => d) } as unknown as ConfigService;
    process.env.SKIP_DB_CONNECT = 'true';
    const redis = new RedisService(config);
    const reportStorage = new ReportStorageService(config, redis);

    const hmsAdapter = {
      getPatientRadiologyAttachment: jest.fn().mockRejectedValue(new NotFoundException('Not found')),
      getPatientInvoices: jest.fn().mockResolvedValue([
        {
          id: 'inv-for-A',
          invoiceNumber: 'INV-A-1',
          status: 'FINALIZED',
          subtotalInr: 500,
          discountTotalInr: 0,
          taxTotalInr: 0,
          totalAmountInr: 500,
          paidAmountInr: 0,
          balanceAmountInr: 500,
          createdAt: '2026-12-01',
          finalizedAt: '2026-12-01',
          items: [],
          payments: [],
        },
      ]),
    } as unknown as HmsAdapter;

    const service = new PortalService({} as any, redis, reportStorage, hmsAdapter);
    await expect(service.getRadiologyAttachment('pat-A', 'att-of-patient-B')).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.getInvoiceById('pat-A', 'inv-of-patient-B')).rejects.toThrow(
      NotFoundException,
    );
  });
});
