import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PortalRole } from '@prisma/client';
import { CaptchaService } from '../../common/captcha/captcha.service';
import { RedisService } from '../../common/redis/redis.service';
import { HmsAdapter } from '../hms-adapter/hms-adapter.interface';
import { NotificationProvidersService } from '../notifications/notification-providers';
import { AuthService } from './auth.service';

describe('AuthService (OTP Login, Refresh Rotation, Reuse Detection, Logout Everywhere)', () => {
  const createHarness = () => {
    const config = {
      get: jest.fn((key: string, fallback?: string) => {
        if (key === 'NODE_ENV') return 'test';
        if (key === 'OTP_SANDBOX_MODE') return 'true';
        if (key === 'CAPTCHA_MODE') return 'dev';
        if (key === 'JWT_ACCESS_SECRET') return 'test-access-secret';
        if (key === 'JWT_REFRESH_SECRET') return 'test-refresh-secret';
        if (key === 'OTP_HASH_SECRET') return 'test-otp-secret';
        return fallback;
      }),
    } as unknown as ConfigService;

    process.env.SKIP_DB_CONNECT = 'true';
    const redis = new RedisService(config);

    const sessions = new Map<string, any>();
    const otpChallenges: any[] = [];
    const auditLogs: any[] = [];
    const user = {
      id: 'pu-1',
      mobileE164: '+919819901001',
      role: PortalRole.PATIENT,
      preferredLocale: 'en',
      isActive: true,
    };

    const prisma: any = {
      otpChallenge: {
        findFirst: jest.fn(async () => [...otpChallenges].reverse().find((c) => !c.consumedAt) ?? null),
        create: jest.fn(async ({ data }: any) => {
          const row = { id: `otp-${otpChallenges.length + 1}`, attempts: 0, consumedAt: null, ...data };
          otpChallenges.push(row);
          return row;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const row = otpChallenges.find((c) => c.id === where.id);
          if (row) Object.assign(row, data);
          return row;
        }),
      },
      portalUser: { upsert: jest.fn().mockResolvedValue(user) },
      consentRecord: { create: jest.fn().mockResolvedValue({}) },
      patientLink: { upsert: jest.fn().mockResolvedValue({}) },
      portalSession: {
        create: jest.fn(async ({ data }: any) => {
          const row = { ...data, revokedAt: null, portalUser: user, createdAt: new Date() };
          sessions.set(data.id, row);
          return row;
        }),
        findUnique: jest.fn(async ({ where }: any) => sessions.get(where.id) ?? null),
        findMany: jest.fn(async () =>
          Array.from(sessions.values()).filter((s) => s.revokedAt === null),
        ),
        update: jest.fn(async ({ where, data }: any) => {
          const row = sessions.get(where.id);
          if (row) Object.assign(row, data);
          return row;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          for (const row of sessions.values()) {
            const matchFamily = !where.tokenFamilyId || row.tokenFamilyId === where.tokenFamilyId;
            const matchUser = !where.portalUserId || row.portalUserId === where.portalUserId;
            const matchId = !where.id || row.id === where.id;
            if (matchFamily && matchUser && matchId && row.revokedAt === null) {
              Object.assign(row, data);
            }
          }
          return { count: 1 };
        }),
      },
      websiteAuditLog: {
        create: jest.fn(async ({ data }: any) => {
          auditLogs.push(data);
          return data;
        }),
      },
    };

    const hmsAdapter = {
      getPatientByMobile: jest.fn().mockResolvedValue([
        {
          id: 'pat-1',
          uhid: 'UHID-2026-000001',
          firstName: 'John',
          lastName: 'Doe',
          mobileMasked: '+91 XXXXX X1001',
        },
      ]),
    } as unknown as HmsAdapter;

    const service = new AuthService(
      prisma,
      redis,
      new CaptchaService(config),
      config,
      { sendSmsMsg91: jest.fn().mockResolvedValue({ providerMessageId: '1', mode: 'sandbox' }) } as unknown as NotificationProvidersService,
      hmsAdapter,
    );

    return { service, sessions, auditLogs };
  };

  it('rotates refresh tokens and revokes entire family on reuse detection', async () => {
    const { service, sessions, auditLogs } = createHarness();

    await service.requestLoginOtp({ mobile: '+919819901001', captchaToken: 'dev-captcha-pass' }, '127.0.0.1');
    const login = await service.verifyLoginOtp(
      { mobile: '+919819901001', otp: '123456', dpdpConsent: true },
      { ipAddress: '127.0.0.1', userAgent: 'jest' },
    );

    const rotated = await service.refreshSession(login.refreshToken, {
      ipAddress: '127.0.0.1',
      userAgent: 'jest',
    });
    expect(rotated.refreshToken).not.toBe(login.refreshToken);

    // Replaying the already-rotated old refresh token triggers reuse detection & family revocation
    await expect(
      service.refreshSession(login.refreshToken, {
        ipAddress: '10.9.9.9',
        userAgent: 'attacker',
      }),
    ).rejects.toThrow(UnauthorizedException);

    // All sessions in that family are now revoked, so even the newer rotated token fails
    for (const s of sessions.values()) {
      expect(s.revokedAt).not.toBeNull();
    }
    expect(auditLogs.some((a) => a.action === 'AUTH_REFRESH_REUSE_DETECTED')).toBe(true);

    await expect(
      service.refreshSession(rotated.refreshToken, {
        ipAddress: '127.0.0.1',
        userAgent: 'jest',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('revokes all active sessions and invalidates access tokens on logoutAllSessions', async () => {
    const { service } = createHarness();
    await service.requestLoginOtp({ mobile: '+919819901001', captchaToken: 'dev-captcha-pass' }, '127.0.0.1');
    const login = await service.verifyLoginOtp(
      { mobile: '+919819901001', otp: '123456', dpdpConsent: true },
      { ipAddress: '127.0.0.1', userAgent: 'jest' },
    );

    const activeBefore = await service.listSessions(login.user.id, 'any');
    expect(activeBefore).toHaveLength(1);

    await service.logoutAllSessions(login.user.id, { ipAddress: '127.0.0.1', userAgent: 'jest' });

    const payload = service.verifyAccessToken(login.accessToken);
    expect(await service.isSessionRevoked(payload)).toBe(true);
    const activeAfter = await service.listSessions(login.user.id, 'any');
    expect(activeAfter).toHaveLength(0);
  });
});
