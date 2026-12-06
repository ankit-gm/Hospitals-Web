import { HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { StaffPermission, StaffRole } from '@hospital-website/shared';
import { AuthService } from '../auth/auth.service';
import {
  STAFF_ACCESS_COOKIE,
  StaffAuthService,
  STAFF_JWT_AUDIENCE,
  STAFF_JWT_ISSUER,
} from './staff-auth.service';
import { StaffAuthGuard } from './staff-auth.guard';
import { StaffIpAllowlistGuard } from './staff-ip-allowlist.guard';
import {
  STAFF_PERMISSIONS_KEY,
  STAFF_ROLES_KEY,
} from './staff-permissions.decorator';
import {
  STAFF_SCRYPT_PARAMS,
  assertStaffPasswordPolicy,
  decryptTotpSecret,
  encryptTotpSecret,
  generateTotpCode,
  hashStaffPassword,
  verifyStaffPassword,
} from './staff-totp.util';

describe('Staff Auth, AES-256-GCM 2FA, Separate Tokens, Lockout & RBAC', () => {
  const STAFF_ACCESS_SECRET = 'staff-access-secret-distinct-min-32-chars-01';
  const STAFF_REFRESH_SECRET = 'staff-refresh-secret-distinct-min-32-chars-02';
  const PORTAL_ACCESS_SECRET = 'portal-access-secret-distinct-min-32-chars-03';
  const PORTAL_REFRESH_SECRET = 'portal-refresh-secret-distinct-min-32-chars-04';
  const TOTP_ENC_KEY = 'staff-totp-aes-256-gcm-secret-min-32-chars-05';

  const makeHarness = (envOverrides: Record<string, string> = {}) => {
    const users: any[] = [];
    const sessions: any[] = [];
    const recoveryCodes: any[] = [];
    const auditLogs: any[] = [];
    const redisStore = new Map<string, any>();

    const env: Record<string, string> = {
      NODE_ENV: 'test',
      ALLOW_DEV_STAFF_SEED: 'false',
      STAFF_JWT_ACCESS_SECRET: STAFF_ACCESS_SECRET,
      STAFF_JWT_REFRESH_SECRET: STAFF_REFRESH_SECRET,
      JWT_ACCESS_SECRET: PORTAL_ACCESS_SECRET,
      JWT_REFRESH_SECRET: PORTAL_REFRESH_SECRET,
      STAFF_TOTP_ENCRYPTION_KEY: TOTP_ENC_KEY,
      STAFF_SESSION_TTL_SECONDS: '14400',
      ...envOverrides,
    };

    const config = {
      get: (key: string, fallback?: string) => env[key] ?? fallback,
    } as unknown as ConfigService;

    const redis: any = {
      getJson: jest.fn(async (k: string) => redisStore.get(k) ?? null),
      setJson: jest.fn(async (k: string, v: any) => {
        redisStore.set(k, v);
      }),
    };

    const prisma: any = {
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
      staffUser: {
        count: jest.fn(async ({ where }: any) => {
          return users.filter(
            (u) =>
              (where?.isSeeded === undefined || u.isSeeded === where.isSeeded) &&
              (where?.isActive === undefined || u.isActive === where.isActive),
          ).length;
        }),
        findUnique: jest.fn(async ({ where }: any) => {
          return (
            users.find(
              (u) =>
                (where.id && u.id === where.id) ||
                (where.email && u.email === where.email),
            ) ?? null
          );
        }),
        findUniqueOrThrow: jest.fn(async ({ where }: any) => {
          const found = users.find((u) => u.id === where.id);
          if (!found) throw new Error('Not found');
          return found;
        }),
        create: jest.fn(async ({ data }: any) => {
          const u = {
            id: `staff-${users.length + 1}`,
            failedLoginAttempts: 0,
            lockedUntil: null,
            failedTotpAttempts: 0,
            totpLockedUntil: null,
            lastTotpStep: null,
            totpSecretEnc: null,
            totpEnabled: false,
            isActive: true,
            isSeeded: false,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...data,
          };
          users.push(u);
          return u;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const u = users.find((x) => x.id === where.id);
          Object.assign(u, data, { updatedAt: new Date() });
          return u;
        }),
      },
      staffRecoveryCode: {
        deleteMany: jest.fn(async ({ where }: any) => {
          for (let i = recoveryCodes.length - 1; i >= 0; i -= 1) {
            if (recoveryCodes[i].staffUserId === where.staffUserId) {
              recoveryCodes.splice(i, 1);
            }
          }
        }),
        create: jest.fn(async ({ data }: any) => {
          const item = { id: `rc-${recoveryCodes.length + 1}`, usedAt: null, ...data };
          recoveryCodes.push(item);
          return item;
        }),
        createMany: jest.fn(async ({ data }: any) => {
          for (const d of data) {
            recoveryCodes.push({ id: `rc-${recoveryCodes.length + 1}`, usedAt: null, ...d });
          }
          return { count: data.length };
        }),
        findFirst: jest.fn(async ({ where }: any) => {
          return (
            recoveryCodes.find(
              (r) =>
                r.staffUserId === where.staffUserId &&
                r.codeHash === where.codeHash &&
                (where.usedAt !== undefined ? r.usedAt === where.usedAt : true),
            ) ?? null
          );
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const r of recoveryCodes) {
            if (r.id === where.id && r.usedAt === null) {
              Object.assign(r, data);
              count += 1;
            }
          }
          return { count };
        }),
      },
      staffSession: {
        create: jest.fn(async ({ data }: any) => {
          const s = { revokedAt: null, previousRefreshHash: null, ...data };
          sessions.push(s);
          return s;
        }),
        findUnique: jest.fn(async ({ where, include }: any) => {
          const s = sessions.find((x) => x.id === where.id);
          if (!s) return null;
          if (include?.staffUser) {
            const staffUser = users.find((u) => u.id === s.staffUserId);
            return { ...s, staffUser };
          }
          return { ...s, staffUser: users.find((u) => u.id === s.staffUserId) };
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const s = sessions.find((x) => x.id === where.id);
          Object.assign(s, data);
          return s;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const s of sessions) {
            const matchId = !where.id || s.id === where.id;
            const matchFam = !where.tokenFamily || s.tokenFamily === where.tokenFamily;
            const matchUser = !where.staffUserId || s.staffUserId === where.staffUserId;
            const matchRevoked = where.revokedAt === undefined || s.revokedAt === where.revokedAt;
            if (matchId && matchFam && matchUser && matchRevoked) {
              Object.assign(s, data);
              count += 1;
            }
          }
          return { count };
        }),
      },
      websiteAuditLog: {
        create: jest.fn(async ({ data }: any) => {
          auditLogs.push(data);
          return data;
        }),
      },
      portalSession: {
        findUnique: jest.fn(async () => null),
      },
    };

    const staffAuthService = new StaffAuthService(prisma, redis, config);
    return {
      staffAuthService,
      prisma,
      users,
      sessions,
      recoveryCodes,
      auditLogs,
      config,
    };
  };

  it('enforces password policy and documents scrypt parameters', () => {
    expect(STAFF_SCRYPT_PARAMS).toEqual({
      N: 16384,
      r: 8,
      p: 1,
      keylen: 64,
      maxmem: 32 * 1024 * 1024,
    });
    expect(() => assertStaffPasswordPolicy('short1A!', 'staff@hospital.local')).toThrow();
    expect(() => assertStaffPasswordPolicy('StaffUser@2026!', 'staffuser@hospital.local')).toThrow();
    expect(() => assertStaffPasswordPolicy('ValidStrong#2026!', 'finance@hospital.local')).not.toThrow();

    const hash = hashStaffPassword('ValidStrong#2026!');
    expect(hash.startsWith('scrypt$16384$8$1$')).toBe(true);
    expect(verifyStaffPassword('ValidStrong#2026!', hash)).toBe(true);
    expect(verifyStaffPassword('WrongStrong#2026!', hash)).toBe(false);
  });

  it('encrypts TOTP secret with AES-256-GCM at rest, supports enrollment + recovery codes + replay protection + lockout', async () => {
    const h = makeHarness();
    const created = await h.staffAuthService.createStaffAccount(
      {
        email: 'newfinance@hospital.local',
        fullName: 'New Finance Staff',
        role: 'FINANCE',
        password: 'StrongFinance#2026!',
      },
      'admin-root',
      { ipAddress: '127.0.0.1', userAgent: 'jest' },
    );

    expect(created.totpEnabled).toBe(false);

    // Password login requires TOTP enrollment first
    const loginRes = await h.staffAuthService.login(
      { email: 'newfinance@hospital.local', password: 'StrongFinance#2026!' },
      { ipAddress: '127.0.0.1', userAgent: 'jest' },
    );
    expect(loginRes.enrollmentRequired).toBe(true);

    const enroll = await h.staffAuthService.beginTotpEnrollment({
      challengeToken: loginRes.challengeToken,
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
    });
    const storedUser = h.users[0];
    expect(storedUser.totpSecretEnc).toMatch(/^v1:/);
    expect(storedUser.totpSecretEnc).not.toContain(enroll.secretBase32);
    expect(decryptTotpSecret(storedUser.totpSecretEnc, TOTP_ENC_KEY)).toBe(enroll.secretBase32);

    const { code: enrollCode } = generateTotpCode(enroll.secretBase32, 0);
    const confirmed = await h.staffAuthService.confirmTotpEnrollment({
      challengeToken: loginRes.challengeToken,
      totpCode: enrollCode,
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
    });
    expect(confirmed.recoveryCodes).toHaveLength(6);
    expect(confirmed.accessToken).toBeTruthy();

    // Subsequent login with the SAME time-step TOTP code must be rejected (replay protection)
    const login2 = await h.staffAuthService.login(
      { email: 'newfinance@hospital.local', password: 'StrongFinance#2026!' },
      { ipAddress: '127.0.0.1', userAgent: 'jest' },
    );
    expect(login2.enrollmentRequired).toBe(false);
    await expect(
      h.staffAuthService.verify2faLogin(
        { challengeToken: login2.challengeToken, totpCode: enrollCode },
        { ipAddress: '127.0.0.1', userAgent: 'jest' },
      ),
    ).rejects.toThrow('TOTP code already used');

    // Single-use recovery code succeeds once and fails on reuse
    const rc = confirmed.recoveryCodes[0]!;
    const okViaRecovery = await h.staffAuthService.verify2faLogin(
      { challengeToken: login2.challengeToken, recoveryCode: rc },
      { ipAddress: '127.0.0.1', userAgent: 'jest' },
    );
    expect(okViaRecovery.staff.role).toBe('FINANCE');

    await expect(
      h.staffAuthService.verify2faLogin(
        { challengeToken: login2.challengeToken, recoveryCode: rc },
        { ipAddress: '127.0.0.1', userAgent: 'jest' },
      ),
    ).rejects.toThrow();

    // 5 failed passwords lock the account (429)
    for (let i = 0; i < 4; i += 1) {
      await expect(
        h.staffAuthService.login(
          { email: 'newfinance@hospital.local', password: 'BadPassword#999!' },
          { ipAddress: '127.0.0.1', userAgent: 'jest' },
        ),
      ).rejects.toThrow('Invalid staff email or password');
    }
    await expect(
      h.staffAuthService.login(
        { email: 'newfinance@hospital.local', password: 'BadPassword#999!' },
        { ipAddress: '127.0.0.1', userAgent: 'jest' },
      ),
    ).rejects.toBeInstanceOf(HttpException);
  });

  it('rejects seeded accounts and ALLOW_DEV_STAFF_SEED=true in production startup', async () => {
    const hSeedFlag = makeHarness({
      NODE_ENV: 'production',
      ALLOW_DEV_STAFF_SEED: 'true',
    });
    await expect(hSeedFlag.staffAuthService.validateStartupSecurity()).rejects.toThrow(
      'ALLOW_DEV_STAFF_SEED cannot be enabled in production',
    );

    const prevSkip = process.env.SKIP_DB_CONNECT;
    delete process.env.SKIP_DB_CONNECT;
    try {
      const hSeededDb = makeHarness({
        NODE_ENV: 'production',
        ALLOW_DEV_STAFF_SEED: 'false',
      });
      hSeededDb.users.push({
        id: 'seeded-1',
        email: 'admin@hospital.local',
        isSeeded: true,
        isActive: true,
      });
      await expect(hSeededDb.staffAuthService.validateStartupSecurity()).rejects.toThrow(
        'seeded staff account(s) detected in production database',
      );
    } finally {
      if (prevSkip !== undefined) process.env.SKIP_DB_CONNECT = prevSkip;
    }
  });

  it('enforces separate JWT secrets, audiences, cookies, refresh reuse detection & RBAC across all 4 roles', async () => {
    const h = makeHarness();
    const roles: Array<{ email: string; role: StaffRole }> = [
      { email: 'admin@hospital.local', role: StaffRole.ADMIN },
      { email: 'finance@hospital.local', role: StaffRole.FINANCE },
      { email: 'frontdesk@hospital.local', role: StaffRole.FRONT_DESK },
      { email: 'editor@hospital.local', role: StaffRole.EDITOR },
    ];

    const issuedTokens = new Map<StaffRole, { accessToken: string; refreshToken: string }>();
    for (const r of roles) {
      const u = await h.staffAuthService.createStaffAccount(
        {
          email: r.email,
          fullName: `${r.role} User`,
          role: r.role,
          password: 'ValidStrong#2026!',
        },
        'root',
        { ipAddress: '127.0.0.1', userAgent: 'jest' },
      );
      const login = await h.staffAuthService.login(
        { email: r.email, password: 'ValidStrong#2026!' },
        { ipAddress: '127.0.0.1', userAgent: 'jest' },
      );
      const enroll = await h.staffAuthService.beginTotpEnrollment({
        challengeToken: login.challengeToken,
        meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
      });
      const { code } = generateTotpCode(enroll.secretBase32);
      const session = await h.staffAuthService.confirmTotpEnrollment({
        challengeToken: login.challengeToken,
        totpCode: code,
        meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
      });
      expect(u.id).toBeTruthy();
      issuedTokens.set(r.role, {
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
      });
    }

    // Rotate refresh token once, then replay the OLD refresh token -> revokes entire family
    const finPair = issuedTokens.get(StaffRole.FINANCE)!;
    const rotated = await h.staffAuthService.refreshSession(finPair.refreshToken, {
      ipAddress: '127.0.0.1',
      userAgent: 'jest',
    });
    expect(rotated.refreshToken).not.toBe(finPair.refreshToken);
    await expect(
      h.staffAuthService.refreshSession(finPair.refreshToken, {
        ipAddress: '127.0.0.1',
        userAgent: 'jest',
      }),
    ).rejects.toThrow('reuse detected');

    // Separate secrets/audiences: Staff token fails on Portal AuthService, Portal token fails on StaffAuthService
    const portalAuth = new AuthService(
      h.prisma,
      { getJson: jest.fn(), setJson: jest.fn() } as any,
      {} as any,
      h.config,
      {} as any,
      {} as any,
    );
    const adminAccess = issuedTokens.get(StaffRole.ADMIN)!.accessToken;
    expect(() => portalAuth.verifyAccessToken(adminAccess)).toThrow();
    expect(
      () =>
        h.staffAuthService.verifyStaffAccessToken(
          'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJhdWQiOiJob3NwaXRhbC1wb3J0YWwiLCJleHAiOjk5OTk5OTk5OTl9.invalid',
        ),
    ).toThrow();

    // StaffAuthGuard role & permission checks across all 4 roles
    const reflector = {
      getAllAndOverride: jest.fn((key: string) => {
        if (key === STAFF_ROLES_KEY) return undefined;
        if (key === STAFF_PERMISSIONS_KEY) return [StaffPermission.PAYMENT_REFUND];
        return undefined;
      }),
    } as unknown as Reflector;

    const guard = new StaffAuthGuard(h.staffAuthService, h.prisma, reflector);
    const checkAccess = async (token: string) => {
      const ctx: any = {
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({
          getRequest: () => ({
            cookies: { [STAFF_ACCESS_COOKIE]: token },
            headers: {},
          }),
        }),
      };
      return guard.canActivate(ctx);
    };

    expect(await checkAccess(adminAccess)).toBe(true);
    expect(await checkAccess(issuedTokens.get(StaffRole.FRONT_DESK)!.accessToken).catch((e) => e.status)).toBe(403);
    expect(await checkAccess(issuedTokens.get(StaffRole.EDITOR)!.accessToken).catch((e) => e.status)).toBe(403);

    // Token verified payload carries staff audience & issuer
    const verifiedAdmin = h.staffAuthService.verifyStaffAccessToken(adminAccess);
    expect(verifiedAdmin.aud).toBe(STAFF_JWT_AUDIENCE);
    expect(verifiedAdmin.iss).toBe(STAFF_JWT_ISSUER);

    // Verify encrypted TOTP secret helper sanity check
    const enc = encryptTotpSecret('JBSWY3DPEHPK3PXP', TOTP_ENC_KEY);
    expect(decryptTotpSecret(enc, TOTP_ENC_KEY)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('enforces optional ADMIN_IP_ALLOWLIST including CIDR ranges', () => {
    const config = {
      get: (k: string, d?: string) => (k === 'ADMIN_IP_ALLOWLIST' ? '10.20.0.0/16,127.0.0.1' : d),
    } as unknown as ConfigService;
    const guard = new StaffIpAllowlistGuard(config);

    const makeCtx = (ip: string): any => ({
      switchToHttp: () => ({
        getRequest: () => ({ ip, socket: { remoteAddress: ip } }),
      }),
    });

    expect(guard.canActivate(makeCtx('10.20.4.55'))).toBe(true);
    expect(guard.canActivate(makeCtx('::ffff:127.0.0.1'))).toBe(true);
    expect(() => guard.canActivate(makeCtx('198.51.100.12'))).toThrow('non-allowlisted IP');
  });
});
