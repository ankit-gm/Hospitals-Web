import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  StaffCreateAccountSchema,
  StaffEnrollConfirmSchema,
  StaffLoginSchema,
  StaffPermission,
  StaffTotpVerifySchema,
} from '@hospital-website/shared';
import {
  STAFF_ACCESS_COOKIE,
  STAFF_CSRF_COOKIE,
  STAFF_REFRESH_COOKIE,
  StaffAuthService,
} from './staff-auth.service';
import { AuthenticatedStaffRequest, StaffAuthGuard } from './staff-auth.guard';
import { StaffCsrfGuard } from './staff-csrf.guard';
import { StaffIpAllowlistGuard } from './staff-ip-allowlist.guard';
import { RequireStaffPermissions } from './staff-permissions.decorator';

@ApiTags('Staff Authentication & RBAC')
@Controller('admin/auth')
@UseGuards(StaffIpAllowlistGuard, StaffCsrfGuard)
export class StaffAuthController {
  constructor(
    private readonly staffAuthService: StaffAuthService,
    private readonly configService: ConfigService,
  ) {}

  private cookieOptions(httpOnly: boolean, maxAgeMs: number) {
    const isProd = this.configService.get<string>('NODE_ENV') === 'production';
    return {
      httpOnly,
      secure: isProd,
      sameSite: 'lax' as const,
      path: '/api/v1',
      maxAge: maxAgeMs,
    };
  }

  private setStaffCookies(
    res: Response,
    tokens: {
      accessToken: string;
      refreshToken: string;
      csrfToken: string;
      accessTtlSeconds: number;
      sessionTtlSeconds: number;
    },
  ) {
    res.cookie(
      STAFF_ACCESS_COOKIE,
      tokens.accessToken,
      this.cookieOptions(true, tokens.accessTtlSeconds * 1000),
    );
    res.cookie(
      STAFF_REFRESH_COOKIE,
      tokens.refreshToken,
      this.cookieOptions(true, tokens.sessionTtlSeconds * 1000),
    );
    res.cookie(
      STAFF_CSRF_COOKIE,
      tokens.csrfToken,
      this.cookieOptions(false, tokens.sessionTtlSeconds * 1000),
    );
  }

  private requestMeta(req: Request) {
    return {
      ipAddress: req.ip || req.socket?.remoteAddress || 'unknown',
      userAgent: req.get('user-agent') || 'unknown',
    };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Staff email/password step 1 (issues 2FA or enrollment challenge)' })
  login(@Body() body: unknown, @Req() req: Request) {
    const parsed = StaffLoginSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    return this.staffAuthService.login(parsed.data, this.requestMeta(req));
  }

  @Post('2fa/enroll/begin')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Generate encrypted TOTP secret and otpauth URI for enrollment' })
  beginEnroll(@Body() body: { challengeToken?: string }, @Req() req: Request) {
    return this.staffAuthService.beginTotpEnrollment({
      challengeToken: body?.challengeToken,
      meta: this.requestMeta(req),
    });
  }

  @Post('2fa/enroll/confirm')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Confirm TOTP enrollment, issue single-use recovery codes and session' })
  async confirmEnroll(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = StaffEnrollConfirmSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    const result = await this.staffAuthService.confirmTotpEnrollment({
      challengeToken: parsed.data.challengeToken,
      totpCode: parsed.data.totpCode,
      meta: this.requestMeta(req),
    });
    this.setStaffCookies(res, result);
    return {
      staff: result.staff,
      sessionId: result.sessionId,
      recoveryCodes: result.recoveryCodes,
      csrfToken: result.csrfToken,
    };
  }

  @Post('2fa/verify')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Verify staff TOTP 2FA or single-use recovery code and issue cookies' })
  async verify2fa(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = StaffTotpVerifySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    const result = await this.staffAuthService.verify2faLogin(parsed.data, this.requestMeta(req));
    this.setStaffCookies(res, result);
    return {
      staff: result.staff,
      sessionId: result.sessionId,
      csrfToken: result.csrfToken,
    };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate staff refresh token with reuse detection' })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookies = (req.cookies || {}) as Record<string, string | undefined>;
    const token = cookies[STAFF_REFRESH_COOKIE];
    if (!token) {
      throw new UnauthorizedException('Missing staff refresh token');
    }
    const result = await this.staffAuthService.refreshSession(token, this.requestMeta(req));
    this.setStaffCookies(res, result);
    return {
      staff: result.staff,
      sessionId: result.sessionId,
      csrfToken: result.csrfToken,
    };
  }

  @Get('me')
  @UseGuards(StaffAuthGuard)
  @ApiOperation({ summary: 'Get authenticated staff user profile & permissions' })
  me(@Req() req: AuthenticatedStaffRequest) {
    const s = req.staffUser!;
    return {
      id: s.sub,
      email: s.email,
      fullName: s.fullName,
      role: s.role,
      permissions: s.permissions,
      sessionId: s.sid,
    };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(StaffAuthGuard)
  @ApiOperation({ summary: 'Revoke current staff session and clear staff cookies' })
  async logout(@Req() req: AuthenticatedStaffRequest, @Res({ passthrough: true }) res: Response) {
    const staff = req.staffUser!;
    const out = await this.staffAuthService.logout(staff.sid, staff.sub, this.requestMeta(req));
    const clearOpts = this.cookieOptions(true, 0);
    res.clearCookie(STAFF_ACCESS_COOKIE, clearOpts);
    res.clearCookie(STAFF_REFRESH_COOKIE, clearOpts);
    res.clearCookie(STAFF_CSRF_COOKIE, this.cookieOptions(false, 0));
    return out;
  }

  @Post('users')
  @UseGuards(StaffAuthGuard)
  @RequireStaffPermissions(StaffPermission.STAFF_MANAGE)
  @ApiOperation({ summary: 'Admin-only: create an individual staff user account (unenrolled 2FA)' })
  createUser(@Body() body: unknown, @Req() req: AuthenticatedStaffRequest) {
    const parsed = StaffCreateAccountSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    return this.staffAuthService.createStaffAccount(
      parsed.data,
      req.staffUser!.sub,
      this.requestMeta(req),
    );
  }
}
