import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StaffRole as PrismaStaffRole } from '@prisma/client';
import {
  STAFF_ROLE_PERMISSIONS,
  StaffCreateAccountInput,
  StaffLoginInput,
  StaffPermission,
  StaffRole,
  StaffTotpVerifyInput,
} from '@hospital-website/shared';
import { RedisService } from '../../common/redis/redis.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  assertStaffPasswordPolicy,
  base32Encode,
  buildOtpAuthUri,
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecretBase32,
  hashRecoveryCode,
  hashStaffPassword,
  verifyStaffPassword,
  verifyTotpCode,
} from './staff-totp.util';

export const STAFF_ACCESS_COOKIE = 'staff_access_token';
export const STAFF_REFRESH_COOKIE = 'staff_refresh_token';
export const STAFF_CSRF_COOKIE = 'staff_csrf_token';

export const STAFF_JWT_ISSUER = 'hospital-bff-staff';
export const STAFF_JWT_AUDIENCE = 'hospital-staff';

const STAFF_ACCESS_TTL_SECONDS = 15 * 60; // 15 minutes
const STAFF_CHALLENGE_TTL_SECONDS = 5 * 60; // 5 minutes
const LOCKOUT_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;

export interface StaffAccessJwtPayload {
  sub: string;
  email: string;
  fullName: string;
  role: StaffRole;
  permissions: StaffPermission[];
  sid: string;
  fid: string;
  type: 'staff_access';
  iss: typeof STAFF_JWT_ISSUER;
  aud: typeof STAFF_JWT_AUDIENCE;
  iat: number;
  exp: number;
}

export interface StaffRefreshJwtPayload {
  sub: string;
  sid: string;
  fid: string;
  jti: string;
  type: 'staff_refresh';
  iss: typeof STAFF_JWT_ISSUER;
  aud: typeof STAFF_JWT_AUDIENCE;
  iat: number;
  exp: number;
}

interface StaffChallengeJwtPayload {
  sub: string;
  email: string;
  purpose: 'login_2fa' | 'enroll_2fa';
  type: 'staff_challenge';
  iss: typeof STAFF_JWT_ISSUER;
  aud: typeof STAFF_JWT_AUDIENCE;
  iat: number;
  exp: number;
}

const DEV_SEED_STAFF_ACCOUNTS: Array<{
  email: string;
  fullName: string;
  role: PrismaStaffRole;
  passwordEnvKey: string;
  defaultPassword: string;
}> = [
  {
    email: 'admin@hospital.local',
    fullName: 'Hospital System Admin',
    role: 'ADMIN',
    passwordEnvKey: 'DEV_STAFF_ADMIN_PASSWORD',
    defaultPassword: 'Admin@Hospital2026!',
  },
  {
    email: 'finance@hospital.local',
    fullName: 'Finance Controller',
    role: 'FINANCE',
    passwordEnvKey: 'DEV_STAFF_FINANCE_PASSWORD',
    defaultPassword: 'Finance@Hospital2026!',
  },
  {
    email: 'finance2@hospital.local',
    fullName: 'Senior Finance Approver',
    role: 'FINANCE',
    passwordEnvKey: 'DEV_STAFF_FINANCE2_PASSWORD',
    defaultPassword: 'Finance2@Hospital2026!',
  },
  {
    email: 'frontdesk@hospital.local',
    fullName: 'Front Desk Coordinator',
    role: 'FRONT_DESK',
    passwordEnvKey: 'DEV_STAFF_FRONTDESK_PASSWORD',
    defaultPassword: 'FrontDesk@Hospital2026!',
  },
  {
    email: 'editor@hospital.local',
    fullName: 'CMS Content Editor',
    role: 'EDITOR',
    passwordEnvKey: 'DEV_STAFF_EDITOR_PASSWORD',
    defaultPassword: 'Editor@Hospital2026!',
  },
];

export function deriveDevTotpSecretForEmail(email: string): string {
  const hash = crypto
    .createHash('sha256')
    .update(`dev-only-totp-seed:${email.toLowerCase()}`)
    .digest()
    .subarray(0, 20);
  return base32Encode(hash);
}

@Injectable()
export class StaffAuthService implements OnModuleInit {
  private readonly logger = new Logger(StaffAuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly configService: ConfigService,
  ) {}

  private get accessSecret(): string {
    return this.configService.get<string>(
      'STAFF_JWT_ACCESS_SECRET',
      'dev-staff-access-secret-change-in-prod-32chars',
    );
  }

  private get refreshSecret(): string {
    return this.configService.get<string>(
      'STAFF_JWT_REFRESH_SECRET',
      'dev-staff-refresh-secret-change-in-prod-32chars',
    );
  }

  private get challengeSecret(): string {
    return this.configService.get<string>(
      'STAFF_JWT_CHALLENGE_SECRET',
      `${this.accessSecret}:mfa-challenge`,
    );
  }

  private get totpEncryptionKey(): string {
    return this.configService.get<string>(
      'STAFF_TOTP_ENCRYPTION_KEY',
      'dev-staff-totp-aes256-key-change-in-prod-32',
    );
  }

  private get sessionTtlSeconds(): number {
    return Number(this.configService.get<string>('STAFF_SESSION_TTL_SECONDS', '14400')); // 4h
  }

  async onModuleInit(): Promise<void> {
    await this.validateStartupSecurity();
    if (process.env.SKIP_DB_CONNECT === 'true') {
      return;
    }
    const nodeEnv = this.configService.get<string>('NODE_ENV', process.env.NODE_ENV || 'development');
    const allowSeed = this.configService.get<string>('ALLOW_DEV_STAFF_SEED', 'true') !== 'false';
    if (nodeEnv !== 'production' && allowSeed) {
      await this.seedDevStaffAccounts();
    }
  }

  async validateStartupSecurity(): Promise<void> {
    const portalAccess = this.configService.get<string>(
      'JWT_ACCESS_SECRET',
      'dev-access-secret-change-in-prod',
    );
    const portalRefresh = this.configService.get<string>(
      'JWT_REFRESH_SECRET',
      'dev-refresh-secret-change-in-prod',
    );

    if (this.accessSecret === portalAccess || this.refreshSecret === portalRefresh) {
      throw new Error(
        'Startup blocked: Staff JWT secrets MUST be separate from Patient Portal JWT secrets',
      );
    }

    const nodeEnv = this.configService.get<string>('NODE_ENV', process.env.NODE_ENV || 'development');
    if (nodeEnv !== 'production') {
      return;
    }

    if (this.configService.get<string>('ALLOW_DEV_STAFF_SEED', 'false') === 'true') {
      throw new Error('Startup blocked: ALLOW_DEV_STAFF_SEED cannot be enabled in production');
    }

    if (
      this.accessSecret.startsWith('dev-') ||
      this.accessSecret.length < 32 ||
      this.refreshSecret.startsWith('dev-') ||
      this.refreshSecret.length < 32 ||
      this.totpEncryptionKey.startsWith('dev-') ||
      this.totpEncryptionKey.length < 32
    ) {
      throw new Error(
        'Startup blocked: Production requires strong >=32 char STAFF_JWT_ACCESS_SECRET, STAFF_JWT_REFRESH_SECRET, and STAFF_TOTP_ENCRYPTION_KEY',
      );
    }

    if (process.env.SKIP_DB_CONNECT !== 'true') {
      const seededCount = await this.prisma.staffUser.count({
        where: { isSeeded: true, isActive: true },
      });
      if (seededCount > 0) {
        throw new Error(
          `Startup blocked: ${seededCount} active seeded staff account(s) detected in production database`,
        );
      }
    }
  }

  private async seedDevStaffAccounts(): Promise<void> {
    for (const acct of DEV_SEED_STAFF_ACCOUNTS) {
      const password = this.configService.get<string>(acct.passwordEnvKey, acct.defaultPassword);
      const existing = await this.prisma.staffUser.findUnique({ where: { email: acct.email } });
      if (existing) {
        continue;
      }

      const totpSecret = deriveDevTotpSecretForEmail(acct.email);
      const totpSecretEnc = encryptTotpSecret(totpSecret, this.totpEncryptionKey);
      const created = await this.prisma.staffUser.create({
        data: {
          email: acct.email,
          fullName: acct.fullName,
          role: acct.role,
          passwordHash: hashStaffPassword(password),
          isActive: true,
          isSeeded: true,
          totpEnabled: true,
          totpSecretEnc,
        },
      });
      const devRecoveryCode = `DEV-${acct.role.slice(0, 4)}-9001`;
      await this.prisma.staffRecoveryCode.create({
        data: {
          staffUserId: created.id,
          codeHash: hashRecoveryCode(devRecoveryCode, this.totpEncryptionKey),
        },
      });
    }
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

  private verifyJwt<T extends { exp: number; iss?: string; aud?: string }>(
    token: string,
    secret: string,
  ): T {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      throw new UnauthorizedException('Invalid staff token');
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
      throw new UnauthorizedException('Invalid staff token signature');
    }
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T;
    if (!decoded.exp || decoded.exp <= Math.floor(Date.now() / 1000)) {
      throw new UnauthorizedException('Staff token expired');
    }
    if (decoded.iss !== STAFF_JWT_ISSUER || decoded.aud !== STAFF_JWT_AUDIENCE) {
      throw new UnauthorizedException('Invalid staff token issuer or audience');
    }
    return decoded;
  }

  verifyStaffAccessToken(token: string): StaffAccessJwtPayload {
    const payload = this.verifyJwt<StaffAccessJwtPayload>(token, this.accessSecret);
    if (payload.type !== 'staff_access') {
      throw new UnauthorizedException('Invalid staff access token type');
    }
    return payload;
  }

  verifyStaffRefreshToken(token: string): StaffRefreshJwtPayload {
    const payload = this.verifyJwt<StaffRefreshJwtPayload>(token, this.refreshSecret);
    if (payload.type !== 'staff_refresh') {
      throw new UnauthorizedException('Invalid staff refresh token type');
    }
    return payload;
  }

  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private async audit(params: {
    actorId: string;
    action: string;
    resourceType: string;
    resourceId: string;
    ipAddress?: string;
    userAgent?: string;
    metadata?: Record<string, unknown>;
  }) {
    await this.prisma.websiteAuditLog
      .create({
        data: {
          actorId: params.actorId,
          actorType: 'STAFF',
          action: params.action,
          resourceType: params.resourceType,
          resourceId: params.resourceId,
          ipAddress: params.ipAddress || 'unknown',
          userAgent: params.userAgent || 'unknown',
          metadata: (params.metadata || {}) as any,
        },
      })
      .catch(() => undefined);
  }

  async login(dto: StaffLoginInput, meta: { ipAddress: string; userAgent: string }) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.staffUser.findUnique({ where: { email } });
    if (!user || !user.isActive) {
      await this.audit({
        actorId: email,
        action: 'STAFF_LOGIN_FAILED',
        resourceType: 'StaffUser',
        resourceId: email,
        ...meta,
        metadata: { reason: 'unknown_or_inactive' },
      });
      throw new UnauthorizedException('Invalid staff email or password');
    }

    const now = new Date();
    if (user.lockedUntil && user.lockedUntil > now) {
      throw new HttpException(
        'Staff account temporarily locked due to repeated failed password attempts',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const passwordValid = verifyStaffPassword(dto.password, user.passwordHash);
    if (!passwordValid) {
      const nextFails = user.failedLoginAttempts + 1;
      const shouldLock = nextFails >= MAX_FAILED_ATTEMPTS;
      await this.prisma.staffUser.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: shouldLock ? 0 : nextFails,
          lockedUntil: shouldLock ? new Date(now.getTime() + LOCKOUT_MS) : null,
        },
      });
      await this.audit({
        actorId: user.id,
        action: shouldLock ? 'STAFF_ACCOUNT_LOCKED' : 'STAFF_LOGIN_FAILED',
        resourceType: 'StaffUser',
        resourceId: user.id,
        ...meta,
        metadata: { attempts: nextFails },
      });
      if (shouldLock) {
        throw new HttpException(
          'Too many failed login attempts; account locked for 15 minutes',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw new UnauthorizedException('Invalid staff email or password');
    }

    await this.prisma.staffUser.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null },
    });

    const nowSec = Math.floor(Date.now() / 1000);
    const purpose = user.totpEnabled ? 'login_2fa' : 'enroll_2fa';
    const challengeToken = this.signJwt(
      {
        sub: user.id,
        email: user.email,
        purpose,
        type: 'staff_challenge',
        iss: STAFF_JWT_ISSUER,
        aud: STAFF_JWT_AUDIENCE,
        iat: nowSec,
        exp: nowSec + STAFF_CHALLENGE_TTL_SECONDS,
      } satisfies StaffChallengeJwtPayload,
      this.challengeSecret,
    );

    return {
      requires2fa: true,
      enrollmentRequired: !user.totpEnabled,
      challengeToken,
      staff: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
      },
    };
  }

  async beginTotpEnrollment(params: {
    challengeToken?: string;
    authenticatedStaffId?: string;
    meta: { ipAddress: string; userAgent: string };
  }) {
    let staffId = params.authenticatedStaffId;
    if (!staffId) {
      if (!params.challengeToken) {
        throw new BadRequestException('challengeToken required to enroll 2FA');
      }
      const decoded = this.verifyJwt<StaffChallengeJwtPayload>(
        params.challengeToken,
        this.challengeSecret,
      );
      if (decoded.type !== 'staff_challenge') {
        throw new UnauthorizedException('Invalid 2FA enrollment challenge');
      }
      staffId = decoded.sub;
    }

    const user = await this.prisma.staffUser.findUnique({ where: { id: staffId } });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Staff user not found');
    }

    const secretBase32 = generateTotpSecretBase32();
    const totpSecretEnc = encryptTotpSecret(secretBase32, this.totpEncryptionKey);
    await this.prisma.staffUser.update({
      where: { id: user.id },
      data: { totpSecretEnc, totpEnabled: false },
    });

    await this.audit({
      actorId: user.id,
      action: 'STAFF_2FA_ENROLL_STARTED',
      resourceType: 'StaffUser',
      resourceId: user.id,
      ...params.meta,
    });

    const hospitalName = this.configService.get<string>(
      'NEXT_PUBLIC_HOSPITAL_NAME',
      'Apollo Memorial Central Hospital',
    );
    return {
      secretBase32,
      otpauthUri: buildOtpAuthUri({
        issuer: `${hospitalName} Staff`,
        accountEmail: user.email,
        secretBase32,
      }),
    };
  }

  async confirmTotpEnrollment(params: {
    challengeToken?: string;
    authenticatedStaffId?: string;
    totpCode: string;
    meta: { ipAddress: string; userAgent: string };
  }) {
    let staffId = params.authenticatedStaffId;
    if (!staffId) {
      if (!params.challengeToken) {
        throw new BadRequestException('challengeToken required to confirm 2FA enrollment');
      }
      const decoded = this.verifyJwt<StaffChallengeJwtPayload>(
        params.challengeToken,
        this.challengeSecret,
      );
      if (decoded.type !== 'staff_challenge') {
        throw new UnauthorizedException('Invalid 2FA enrollment challenge');
      }
      staffId = decoded.sub;
    }

    const user = await this.prisma.staffUser.findUnique({ where: { id: staffId } });
    if (!user || !user.isActive || !user.totpSecretEnc) {
      throw new BadRequestException('2FA enrollment has not been initiated');
    }

    const secretBase32 = decryptTotpSecret(user.totpSecretEnc, this.totpEncryptionKey);
    const check = verifyTotpCode(secretBase32, params.totpCode);
    if (!check.valid || check.matchedStep === null) {
      throw new UnauthorizedException('Invalid TOTP code during enrollment');
    }

    const plainRecoveryCodes = generateRecoveryCodes(6);
    await this.prisma.$transaction(async (tx) => {
      await tx.staffUser.update({
        where: { id: user.id },
        data: {
          totpEnabled: true,
          lastTotpStep: check.matchedStep,
          failedTotpAttempts: 0,
          totpLockedUntil: null,
        },
      });
      await tx.staffRecoveryCode.deleteMany({ where: { staffUserId: user.id } });
      await tx.staffRecoveryCode.createMany({
        data: plainRecoveryCodes.map((code) => ({
          staffUserId: user.id,
          codeHash: hashRecoveryCode(code, this.totpEncryptionKey),
        })),
      });
    });

    const session = await this.issueStaffSession(user, params.meta);
    await this.audit({
      actorId: user.id,
      action: 'STAFF_2FA_ENROLLED',
      resourceType: 'StaffUser',
      resourceId: user.id,
      ...params.meta,
    });

    return {
      ...session,
      recoveryCodes: plainRecoveryCodes,
    };
  }

  private async verifyUser2faOrRecoveryCode(params: {
    staffUserId: string;
    totpCode?: string;
    recoveryCode?: string;
    meta: { ipAddress: string; userAgent: string };
  }): Promise<void> {
    const user = await this.prisma.staffUser.findUnique({ where: { id: params.staffUserId } });
    if (!user || !user.isActive || !user.totpEnabled || !user.totpSecretEnc) {
      throw new UnauthorizedException('Staff 2FA is not active for this account');
    }

    const now = new Date();
    if (user.totpLockedUntil && user.totpLockedUntil > now) {
      throw new HttpException(
        '2FA temporarily locked due to repeated invalid codes',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (params.recoveryCode) {
      const codeHash = hashRecoveryCode(params.recoveryCode, this.totpEncryptionKey);
      const match = await this.prisma.staffRecoveryCode.findFirst({
        where: { staffUserId: user.id, codeHash, usedAt: null },
      });
      if (match) {
        const updated = await this.prisma.staffRecoveryCode.updateMany({
          where: { id: match.id, usedAt: null },
          data: { usedAt: now },
        });
        if (updated.count === 1) {
          await this.prisma.staffUser.update({
            where: { id: user.id },
            data: { failedTotpAttempts: 0, totpLockedUntil: null },
          });
          await this.audit({
            actorId: user.id,
            action: 'STAFF_RECOVERY_CODE_USED',
            resourceType: 'StaffRecoveryCode',
            resourceId: match.id,
            ...params.meta,
          });
          return;
        }
      }
    } else if (params.totpCode) {
      const secretBase32 = decryptTotpSecret(user.totpSecretEnc, this.totpEncryptionKey);
      const check = verifyTotpCode(secretBase32, params.totpCode);
      if (check.valid && check.matchedStep !== null) {
        // Replay protection: strictly reject reused or older TOTP time step
        if (user.lastTotpStep !== null && check.matchedStep <= user.lastTotpStep) {
          await this.audit({
            actorId: user.id,
            action: 'STAFF_2FA_REPLAY_REJECTED',
            resourceType: 'StaffUser',
            resourceId: user.id,
            ...params.meta,
            metadata: { step: check.matchedStep },
          });
          throw new UnauthorizedException('TOTP code already used; wait for the next 30s code');
        }
        await this.prisma.staffUser.update({
          where: { id: user.id },
          data: {
            lastTotpStep: check.matchedStep,
            failedTotpAttempts: 0,
            totpLockedUntil: null,
          },
        });
        return;
      }
    } else {
      throw new BadRequestException('Provide totpCode or recoveryCode');
    }

    // Invalid code -> increment 2FA failure counter / lock out
    const nextFails = user.failedTotpAttempts + 1;
    const shouldLock = nextFails >= MAX_FAILED_ATTEMPTS;
    await this.prisma.staffUser.update({
      where: { id: user.id },
      data: {
        failedTotpAttempts: shouldLock ? 0 : nextFails,
        totpLockedUntil: shouldLock ? new Date(now.getTime() + LOCKOUT_MS) : null,
      },
    });
    await this.audit({
      actorId: user.id,
      action: shouldLock ? 'STAFF_2FA_LOCKED' : 'STAFF_2FA_FAILED',
      resourceType: 'StaffUser',
      resourceId: user.id,
      ...params.meta,
      metadata: { attempts: nextFails },
    });
    if (shouldLock) {
      throw new HttpException(
        'Too many invalid 2FA attempts; 2FA locked for 15 minutes',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    throw new UnauthorizedException('Invalid 2FA or recovery code');
  }

  async verify2faLogin(dto: StaffTotpVerifyInput, meta: { ipAddress: string; userAgent: string }) {
    const decoded = this.verifyJwt<StaffChallengeJwtPayload>(
      dto.challengeToken,
      this.challengeSecret,
    );
    if (decoded.type !== 'staff_challenge' || decoded.purpose !== 'login_2fa') {
      throw new UnauthorizedException('Invalid 2FA login challenge');
    }

    await this.verifyUser2faOrRecoveryCode({
      staffUserId: decoded.sub,
      totpCode: dto.totpCode,
      recoveryCode: dto.recoveryCode,
      meta,
    });

    const user = await this.prisma.staffUser.findUniqueOrThrow({ where: { id: decoded.sub } });
    const session = await this.issueStaffSession(user, meta);
    await this.audit({
      actorId: user.id,
      action: 'STAFF_LOGIN_SUCCESS',
      resourceType: 'StaffSession',
      resourceId: session.sessionId,
      ...meta,
      metadata: { role: user.role },
    });
    return session;
  }

  async verifyStepUp2fa(params: {
    staffUserId: string;
    sessionId: string;
    totpCode?: string;
    recoveryCode?: string;
    meta: { ipAddress: string; userAgent: string };
  }) {
    if (!params.totpCode && !params.recoveryCode) {
      throw new ForbiddenException('Fresh 2FA step-up code (totpCode) is required for this action');
    }
    await this.verifyUser2faOrRecoveryCode({
      staffUserId: params.staffUserId,
      totpCode: params.totpCode,
      recoveryCode: params.recoveryCode,
      meta: params.meta,
    });
    await this.prisma.staffSession.updateMany({
      where: { id: params.sessionId, staffUserId: params.staffUserId, revokedAt: null },
      data: { last2faVerifiedAt: new Date() },
    });
    await this.audit({
      actorId: params.staffUserId,
      action: 'STAFF_2FA_STEP_UP_VERIFIED',
      resourceType: 'StaffSession',
      resourceId: params.sessionId,
      ...params.meta,
    });
  }

  private async issueStaffSession(
    user: { id: string; email: string; fullName: string; role: PrismaStaffRole },
    meta: { ipAddress: string; userAgent: string },
    existingFamily?: string,
    existingSessionId?: string,
  ) {
    const role = user.role as unknown as StaffRole;
    const permissions = STAFF_ROLE_PERMISSIONS[role] || [];
    const sessionId = existingSessionId || crypto.randomUUID();
    const tokenFamily = existingFamily || crypto.randomUUID();
    const nowSec = Math.floor(Date.now() / 1000);

    const accessToken = this.signJwt(
      {
        sub: user.id,
        email: user.email,
        fullName: user.fullName,
        role,
        permissions,
        sid: sessionId,
        fid: tokenFamily,
        type: 'staff_access',
        iss: STAFF_JWT_ISSUER,
        aud: STAFF_JWT_AUDIENCE,
        iat: nowSec,
        exp: nowSec + STAFF_ACCESS_TTL_SECONDS,
      } satisfies StaffAccessJwtPayload,
      this.accessSecret,
    );

    const refreshToken = this.signJwt(
      {
        sub: user.id,
        sid: sessionId,
        fid: tokenFamily,
        jti: crypto.randomUUID(),
        type: 'staff_refresh',
        iss: STAFF_JWT_ISSUER,
        aud: STAFF_JWT_AUDIENCE,
        iat: nowSec,
        exp: nowSec + this.sessionTtlSeconds,
      } satisfies StaffRefreshJwtPayload,
      this.refreshSecret,
    );

    const refreshHash = this.hashToken(refreshToken);
    if (!existingSessionId) {
      await this.prisma.staffSession.create({
        data: {
          id: sessionId,
          staffUserId: user.id,
          tokenFamily,
          currentRefreshHash: refreshHash,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          last2faVerifiedAt: new Date(),
          expiresAt: new Date(Date.now() + this.sessionTtlSeconds * 1000),
        },
      });
    } else {
      await this.prisma.staffSession.update({
        where: { id: existingSessionId },
        data: {
          currentRefreshHash: refreshHash,
          expiresAt: new Date(Date.now() + this.sessionTtlSeconds * 1000),
        },
      });
    }

    const csrfToken = crypto.randomBytes(24).toString('hex');
    return {
      sessionId,
      staff: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role,
        permissions,
      },
      accessToken,
      refreshToken,
      csrfToken,
      accessTtlSeconds: STAFF_ACCESS_TTL_SECONDS,
      sessionTtlSeconds: this.sessionTtlSeconds,
    };
  }

  async refreshSession(rawRefreshToken: string, meta: { ipAddress: string; userAgent: string }) {
    const decoded = this.verifyStaffRefreshToken(rawRefreshToken);
    const tokenHash = this.hashToken(rawRefreshToken);

    const session = await this.prisma.staffSession.findUnique({
      where: { id: decoded.sid },
      include: { staffUser: true },
    });
    if (!session) {
      throw new UnauthorizedException('Staff session not found');
    }

    const isCurrent = session.currentRefreshHash === tokenHash;
    if (!isCurrent || session.revokedAt !== null) {
      // Refresh token reuse or revoked-family replay -> revoke entire family & user sessions
      const now = new Date();
      await this.prisma.staffSession.updateMany({
        where: { tokenFamily: session.tokenFamily, revokedAt: null },
        data: { revokedAt: now, revokedReason: 'REFRESH_TOKEN_REUSE_DETECTED' },
      });
      await this.redis.setJson(
        `revoked_staff_family:${session.tokenFamily}`,
        { revoked: true },
        this.sessionTtlSeconds,
      );
      await this.redis.setJson(
        `revoked_staff_session:${session.id}`,
        { revoked: true },
        STAFF_ACCESS_TTL_SECONDS,
      );
      await this.audit({
        actorId: session.staffUserId,
        action: 'STAFF_REFRESH_REUSE_DETECTED',
        resourceType: 'StaffSessionFamily',
        resourceId: session.tokenFamily,
        ...meta,
        metadata: { sessionId: session.id },
      });
      throw new UnauthorizedException('Staff refresh token reuse detected; session family revoked');
    }

    if (session.expiresAt <= new Date() || !session.staffUser.isActive) {
      throw new UnauthorizedException('Staff session expired or inactive');
    }

    await this.prisma.staffSession.update({
      where: { id: session.id },
      data: { previousRefreshHash: session.currentRefreshHash },
    });

    return this.issueStaffSession(session.staffUser, meta, session.tokenFamily, session.id);
  }

  async isStaffSessionRevoked(payload: StaffAccessJwtPayload): Promise<boolean> {
    const [sidRevoked, famRevoked] = await Promise.all([
      this.redis.getJson<{ revoked: boolean }>(`revoked_staff_session:${payload.sid}`),
      this.redis.getJson<{ revoked: boolean }>(`revoked_staff_family:${payload.fid}`),
    ]);
    return Boolean(sidRevoked?.revoked || famRevoked?.revoked);
  }

  async logout(sessionId: string, staffUserId: string, meta: { ipAddress: string; userAgent: string }) {
    await this.prisma.staffSession.updateMany({
      where: { id: sessionId, staffUserId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'LOGOUT' },
    });
    await this.redis.setJson(
      `revoked_staff_session:${sessionId}`,
      { revoked: true },
      STAFF_ACCESS_TTL_SECONDS,
    );
    await this.audit({
      actorId: staffUserId,
      action: 'STAFF_LOGOUT',
      resourceType: 'StaffSession',
      resourceId: sessionId,
      ...meta,
    });
    return { loggedOut: true };
  }

  async createStaffAccount(
    dto: StaffCreateAccountInput,
    createdByStaffId: string,
    meta: { ipAddress: string; userAgent: string },
  ) {
    const email = dto.email.trim().toLowerCase();
    assertStaffPasswordPolicy(dto.password, email);

    const existing = await this.prisma.staffUser.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Staff account already exists for this email');
    }

    const created = await this.prisma.staffUser.create({
      data: {
        email,
        fullName: dto.fullName.trim(),
        role: dto.role as PrismaStaffRole,
        passwordHash: hashStaffPassword(dto.password),
        isActive: true,
        isSeeded: false,
        totpEnabled: false,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        totpEnabled: true,
        createdAt: true,
      },
    });

    await this.audit({
      actorId: createdByStaffId,
      action: 'STAFF_ACCOUNT_CREATED',
      resourceType: 'StaffUser',
      resourceId: created.id,
      ...meta,
      metadata: { role: created.role, targetEmail: created.email },
    });
    return created;
  }
}
