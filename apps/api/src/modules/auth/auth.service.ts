import crypto from 'node:crypto';
import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DpdpPurpose, OtpPurpose, PortalRole } from '@prisma/client';
import {
  BookingOtpRequestInput,
  PortalLoginOtpVerifyInput,
  maskMobile,
} from '@hospital-website/shared';
import { CaptchaService } from '../../common/captcha/captcha.service';
import { RedisService } from '../../common/redis/redis.service';
import { PrismaService } from '../../prisma/prisma.service';
import { HMS_ADAPTER_TOKEN, HmsAdapter } from '../hms-adapter/hms-adapter.interface';
import { NotificationProvidersService } from '../notifications/notification-providers';

const ACCESS_TTL_SECONDS = 15 * 60; // 15 minutes
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_LOCKOUT_MS = 15 * 60 * 1000;

export interface AccessJwtPayload {
  sub: string;
  mobile: string;
  role: PortalRole | string;
  sid: string;
  fid: string;
  type: 'access';
  iss?: string;
  aud?: string;
  iat: number;
  exp: number;
}

export interface RefreshJwtPayload {
  sub: string;
  sid: string;
  fid: string;
  jti: string;
  type: 'refresh';
  iss?: string;
  aud?: string;
  iat: number;
  exp: number;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly captchaService: CaptchaService,
    private readonly configService: ConfigService,
    private readonly notificationProviders: NotificationProvidersService,
    @Inject(HMS_ADAPTER_TOKEN) private readonly hmsAdapter: HmsAdapter,
  ) {}

  private get accessSecret(): string {
    return this.configService.get<string>('JWT_ACCESS_SECRET', 'dev-access-secret-change-in-prod');
  }

  private get refreshSecret(): string {
    return this.configService.get<string>('JWT_REFRESH_SECRET', 'dev-refresh-secret-change-in-prod');
  }

  private get otpSecret(): string {
    return this.configService.get<string>('OTP_HASH_SECRET', 'dev-otp-hmac-secret-change-in-prod');
  }

  private hashOtp(mobile: string, otp: string): string {
    return crypto
      .createHmac('sha256', this.otpSecret)
      .update(`login:${mobile}:${otp}`)
      .digest('hex');
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private signJwt(payload: object, secret: string): string {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto
      .createHmac('sha256', secret)
      .update(`${header}.${body}`)
      .digest('base64url');
    return `${header}.${body}.${sig}`;
  }

  verifyJwt<T extends { exp: number }>(token: string, secret: string): T {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      throw new UnauthorizedException('Invalid authentication token');
    }
    const [header, body, sig] = parts;
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${header}.${body}`)
      .digest('base64url');

    if (
      sig.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
    ) {
      throw new UnauthorizedException('Invalid token signature');
    }

    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
    if (!decoded.exp || decoded.exp <= Math.floor(Date.now() / 1000)) {
      throw new UnauthorizedException('Authentication token expired');
    }
    return decoded;
  }

  verifyAccessToken(token: string): AccessJwtPayload {
    const decoded = this.verifyJwt<AccessJwtPayload>(token, this.accessSecret);
    if (
      decoded.type !== 'access' ||
      decoded.aud !== 'hospital-portal' ||
      decoded.iss !== 'hospital-bff-portal'
    ) {
      throw new UnauthorizedException('Invalid portal access token type or audience');
    }
    return decoded;
  }

  verifyRefreshToken(token: string): RefreshJwtPayload {
    const decoded = this.verifyJwt<RefreshJwtPayload>(token, this.refreshSecret);
    if (
      decoded.type !== 'refresh' ||
      decoded.aud !== 'hospital-portal' ||
      decoded.iss !== 'hospital-bff-portal'
    ) {
      throw new UnauthorizedException('Invalid portal refresh token type or audience');
    }
    return decoded;
  }

  async isSessionRevoked(payload: AccessJwtPayload): Promise<boolean> {
    const [sidRevoked, familyRevoked, userRevokedBefore] = await Promise.all([
      this.redis.getJson<{ revoked: boolean }>(`revoked_session:${payload.sid}`),
      this.redis.getJson<{ revoked: boolean }>(`revoked_family:${payload.fid}`),
      this.redis.getJson<{ revokedAtMs: number }>(`revoked_user_before:${payload.sub}`),
    ]);
    if (sidRevoked?.revoked || familyRevoked?.revoked) {
      return true;
    }
    if (userRevokedBefore?.revokedAtMs && payload.iat * 1000 <= userRevokedBefore.revokedAtMs) {
      return true;
    }
    return false;
  }

  async requestLoginOtp(dto: BookingOtpRequestInput, ipAddress: string) {
    const nodeEnv = this.configService.get<string>('NODE_ENV', process.env.NODE_ENV || 'development');
    const sandboxFlag = this.configService.get<string>('OTP_SANDBOX_MODE', '');
    if (nodeEnv === 'production' && sandboxFlag === 'true') {
      throw new ServiceUnavailableException('OTP sandbox mode is disabled in production');
    }

    const perMobileCount = await this.redis.incrementWithTtl(`portal_otp:mobile:${dto.mobile}`, 60);
    if (perMobileCount > 5) {
      throw new HttpException('Too many OTP requests for this mobile number', HttpStatus.TOO_MANY_REQUESTS);
    }

    const perIpCount = await this.redis.incrementWithTtl(`portal_otp:ip:${ipAddress}`, 60);
    if (perIpCount > 10) {
      throw new HttpException('Too many OTP requests from this IP', HttpStatus.TOO_MANY_REQUESTS);
    }

    await this.captchaService.verify(dto.captchaToken, ipAddress);

    const now = new Date();
    const recentLock = await this.prisma.otpChallenge.findFirst({
      where: {
        mobileE164: dto.mobile,
        purpose: OtpPurpose.LOGIN,
        lockedUntil: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (recentLock) {
      throw new ForbiddenException('Too many failed OTP attempts; please retry later');
    }

    const sandboxMode =
      nodeEnv !== 'production' &&
      this.configService.get<string>('OTP_SANDBOX_MODE', 'true') === 'true';
    const otpCode = sandboxMode ? '123456' : String(crypto.randomInt(100000, 999999));

    await this.prisma.otpChallenge.create({
      data: {
        mobileE164: dto.mobile,
        otpHash: this.hashOtp(dto.mobile, otpCode),
        purpose: OtpPurpose.LOGIN,
        expiresAt: new Date(now.getTime() + OTP_TTL_MS),
      },
    });

    await this.notificationProviders.sendSmsMsg91({
      mobileE164: dto.mobile,
      templateKey: 'PORTAL_LOGIN_OTP',
      variables: { otp: otpCode },
    });

    return {
      sent: true,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      ...(sandboxMode ? { sandboxHint: '123456' } : {}),
    };
  }

  async verifyLoginOtp(
    dto: PortalLoginOtpVerifyInput,
    meta: { ipAddress: string; userAgent: string },
  ) {
    const now = new Date();
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: {
        mobileE164: dto.mobile,
        purpose: OtpPurpose.LOGIN,
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!challenge || challenge.expiresAt <= now) {
      throw new UnauthorizedException('OTP expired or not requested');
    }
    if (challenge.lockedUntil && challenge.lockedUntil > now) {
      throw new ForbiddenException('OTP verification temporarily locked');
    }

    const expectedHash = this.hashOtp(dto.mobile, dto.otp);
    if (expectedHash !== challenge.otpHash) {
      const nextAttempts = challenge.attempts + 1;
      await this.prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: {
          attempts: nextAttempts,
          ...(nextAttempts >= 5 ? { lockedUntil: new Date(now.getTime() + OTP_LOCKOUT_MS) } : {}),
        },
      });
      throw new UnauthorizedException('Invalid OTP code');
    }

    await this.prisma.otpChallenge.update({
      where: { id: challenge.id },
      data: { consumedAt: now },
    });

    const portalUser = await this.prisma.portalUser.upsert({
      where: { mobileE164: dto.mobile },
      update: { isActive: true, lastLoginAt: now },
      create: { mobileE164: dto.mobile, lastLoginAt: now },
    });

    const policyVersion = this.configService.get<string>('DPDP_CONSENT_POLICY_VERSION', '2026.1');
    const subjectHash = crypto.createHash('sha256').update(dto.mobile).digest('hex');

    await this.prisma.consentRecord.create({
      data: {
        portalUserId: portalUser.id,
        subjectHash,
        purpose: DpdpPurpose.PORTAL_ACCESS,
        policyVersion,
        granted: true,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });

    // Auto-link HMS patient profiles matching the verified mobile number
    try {
      const hmsPatients = await this.hmsAdapter.getPatientByMobile(dto.mobile);
      for (let i = 0; i < hmsPatients.length; i += 1) {
        const p = hmsPatients[i]!;
        await this.prisma.patientLink.upsert({
          where: {
            portalUserId_hmsPatientId: {
              portalUserId: portalUser.id,
              hmsPatientId: p.id,
            },
          },
          update: {
            displayName: `${p.firstName} ${p.lastName}`,
            hmsUhid: p.uhid,
          },
          create: {
            portalUserId: portalUser.id,
            hmsPatientId: p.id,
            hmsUhid: p.uhid,
            displayName: `${p.firstName} ${p.lastName}`,
            relationship: 'SELF',
            isPrimary: i === 0,
          },
        });
      }
    } catch {
      // Non-fatal if HMS is temporarily unreachable during portal login
    }

    const tokenFamilyId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();
    const issued = await this.createSessionTokens({
      portalUserId: portalUser.id,
      mobileE164: portalUser.mobileE164,
      role: portalUser.role,
      sessionId,
      tokenFamilyId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    await this.prisma.websiteAuditLog.create({
      data: {
        actorId: portalUser.id,
        actorType: 'PATIENT',
        action: 'PORTAL_LOGIN',
        resourceType: 'PortalSession',
        resourceId: sessionId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { mobileMasked: maskMobile(portalUser.mobileE164) },
      },
    });

    return {
      user: {
        id: portalUser.id,
        mobileMasked: maskMobile(portalUser.mobileE164),
        role: portalUser.role,
        preferredLocale: portalUser.preferredLocale,
      },
      ...issued,
    };
  }

  private async createSessionTokens(params: {
    portalUserId: string;
    mobileE164: string;
    role: PortalRole;
    sessionId: string;
    tokenFamilyId: string;
    ipAddress: string;
    userAgent: string;
  }) {
    const nowSec = Math.floor(Date.now() / 1000);
    const accessToken = this.signJwt(
      {
        sub: params.portalUserId,
        mobile: params.mobileE164,
        role: params.role,
        sid: params.sessionId,
        fid: params.tokenFamilyId,
        type: 'access',
        iss: 'hospital-bff-portal',
        aud: 'hospital-portal',
        iat: nowSec,
        exp: nowSec + ACCESS_TTL_SECONDS,
      } satisfies AccessJwtPayload,
      this.accessSecret,
    );

    const refreshToken = this.signJwt(
      {
        sub: params.portalUserId,
        sid: params.sessionId,
        fid: params.tokenFamilyId,
        jti: crypto.randomUUID(),
        type: 'refresh',
        iss: 'hospital-bff-portal',
        aud: 'hospital-portal',
        iat: nowSec,
        exp: nowSec + REFRESH_TTL_SECONDS,
      } satisfies RefreshJwtPayload,
      this.refreshSecret,
    );

    await this.prisma.portalSession.create({
      data: {
        id: params.sessionId,
        portalUserId: params.portalUserId,
        tokenFamilyId: params.tokenFamilyId,
        refreshTokenHash: this.hashToken(refreshToken),
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        expiresAt: new Date(Date.now() + REFRESH_TTL_SECONDS * 1000),
      },
    });

    const csrfToken = crypto.randomBytes(24).toString('hex');

    return {
      accessToken,
      refreshToken,
      csrfToken,
      accessMaxAgeMs: ACCESS_TTL_SECONDS * 1000,
      refreshMaxAgeMs: REFRESH_TTL_SECONDS * 1000,
    };
  }

  async refreshSession(
    rawRefreshToken: string | undefined,
    meta: { ipAddress: string; userAgent: string },
  ) {
    if (!rawRefreshToken) {
      throw new UnauthorizedException('Refresh token missing');
    }

    const decoded = this.verifyRefreshToken(rawRefreshToken);
    const existing = await this.prisma.portalSession.findUnique({
      where: { id: decoded.sid },
      include: { portalUser: true },
    });

    if (!existing) {
      throw new UnauthorizedException('Session not found');
    }

    const incomingHash = this.hashToken(rawRefreshToken);
    const now = new Date();

    // Reuse detection: any attempt to replay a rotated/revoked token OR mismatched hash revokes entire family
    if (existing.revokedAt !== null || existing.refreshTokenHash !== incomingHash) {
      await this.prisma.portalSession.updateMany({
        where: { tokenFamilyId: existing.tokenFamilyId, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.redis.setJson(
        `revoked_family:${existing.tokenFamilyId}`,
        { revoked: true },
        REFRESH_TTL_SECONDS,
      );
      await this.prisma.websiteAuditLog.create({
        data: {
          actorId: existing.portalUserId,
          actorType: 'PATIENT',
          action: 'AUTH_REFRESH_REUSE_DETECTED',
          resourceType: 'PortalSessionFamily',
          resourceId: existing.tokenFamilyId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { replayedSessionId: existing.id },
        },
      });
      throw new UnauthorizedException('Refresh token reuse detected; session family revoked');
    }

    if (existing.expiresAt <= now || !existing.portalUser.isActive) {
      throw new UnauthorizedException('Refresh session expired or account inactive');
    }

    // Rotate: mark old session revoked & issue new session in the same tokenFamilyId
    await this.prisma.portalSession.update({
      where: { id: existing.id },
      data: { revokedAt: now },
    });
    await this.redis.setJson(`revoked_session:${existing.id}`, { revoked: true }, ACCESS_TTL_SECONDS);

    const nextSessionId = crypto.randomUUID();
    const tokens = await this.createSessionTokens({
      portalUserId: existing.portalUserId,
      mobileE164: existing.portalUser.mobileE164,
      role: existing.portalUser.role,
      sessionId: nextSessionId,
      tokenFamilyId: existing.tokenFamilyId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      user: {
        id: existing.portalUser.id,
        mobileMasked: maskMobile(existing.portalUser.mobileE164),
        role: existing.portalUser.role,
        preferredLocale: existing.portalUser.preferredLocale,
      },
      ...tokens,
    };
  }

  async listSessions(portalUserId: string, currentSessionId: string) {
    const now = new Date();
    const rows = await this.prisma.portalSession.findMany({
      where: {
        portalUserId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        expiresAt: true,
      },
    });

    return rows.map((r) => ({
      ...r,
      isCurrent: r.id === currentSessionId,
    }));
  }

  async logoutCurrentSession(
    portalUserId: string,
    sessionId: string,
    meta: { ipAddress: string; userAgent: string },
  ) {
    const now = new Date();
    await this.prisma.portalSession.updateMany({
      where: { id: sessionId, portalUserId, revokedAt: null },
      data: { revokedAt: now },
    });
    await this.redis.setJson(`revoked_session:${sessionId}`, { revoked: true }, ACCESS_TTL_SECONDS);
    await this.prisma.websiteAuditLog.create({
      data: {
        actorId: portalUserId,
        actorType: 'PATIENT',
        action: 'PORTAL_LOGOUT',
        resourceType: 'PortalSession',
        resourceId: sessionId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });
  }

  async logoutAllSessions(
    portalUserId: string,
    meta: { ipAddress: string; userAgent: string },
  ) {
    const now = new Date();
    await this.prisma.portalSession.updateMany({
      where: { portalUserId, revokedAt: null },
      data: { revokedAt: now },
    });
    await this.redis.setJson(
      `revoked_user_before:${portalUserId}`,
      { revokedAtMs: now.getTime() },
      ACCESS_TTL_SECONDS,
    );
    await this.prisma.websiteAuditLog.create({
      data: {
        actorId: portalUserId,
        actorType: 'PATIENT',
        action: 'PORTAL_LOGOUT_ALL',
        resourceType: 'PortalUser',
        resourceId: portalUserId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });
  }
}
