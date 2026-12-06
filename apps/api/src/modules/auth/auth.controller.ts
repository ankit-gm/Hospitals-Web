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
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { BookingOtpRequestSchema, PortalLoginOtpVerifySchema, maskMobile } from '@hospital-website/shared';
import { AuthService } from './auth.service';
import { AuthenticatedPortalRequest, PortalAuthGuard } from './portal-auth.guard';
import { PortalCsrfGuard } from './portal-csrf.guard';

@ApiTags('Portal Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

  private setAuthCookies(
    res: Response,
    tokens: {
      accessToken: string;
      refreshToken: string;
      csrfToken: string;
      accessMaxAgeMs: number;
      refreshMaxAgeMs: number;
    },
  ) {
    const isProd =
      this.configService.get<string>('NODE_ENV', process.env.NODE_ENV || 'development') === 'production';

    res.cookie('access_token', tokens.accessToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: tokens.accessMaxAgeMs,
    });
    res.cookie('refresh_token', tokens.refreshToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      path: '/api/v1/auth',
      maxAge: tokens.refreshMaxAgeMs,
    });
    res.cookie('csrf_token', tokens.csrfToken, {
      httpOnly: false,
      secure: isProd,
      sameSite: 'lax',
      path: '/',
      maxAge: tokens.refreshMaxAgeMs,
    });
  }

  private clearAuthCookies(res: Response) {
    res.clearCookie('access_token', { path: '/' });
    res.clearCookie('refresh_token', { path: '/api/v1/auth' });
    res.clearCookie('csrf_token', { path: '/' });
  }

  @Post('otp/request')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send Patient Portal login OTP via mobile' })
  requestOtp(@Body() body: unknown, @Req() req: AuthenticatedPortalRequest) {
    const parsed = BookingOtpRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    return this.authService.requestLoginOtp(
      parsed.data,
      req.ip || req.socket.remoteAddress || 'unknown',
    );
  }

  @Post('otp/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify OTP and establish httpOnly JWT cookie session' })
  async verifyOtp(
    @Body() body: unknown,
    @Req() req: AuthenticatedPortalRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = PortalLoginOtpVerifySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }

    const result = await this.authService.verifyLoginOtp(parsed.data, {
      ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
      userAgent: req.get('user-agent') || 'unknown',
    });

    this.setAuthCookies(res, result);
    return {
      user: result.user,
      csrfToken: result.csrfToken,
    };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @UseGuards(PortalCsrfGuard)
  @ApiOperation({ summary: 'Rotate refresh token with family reuse detection' })
  async refresh(
    @Req() req: AuthenticatedPortalRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rawRefresh = (req.cookies as Record<string, string> | undefined)?.refresh_token;
    try {
      const result = await this.authService.refreshSession(rawRefresh, {
        ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
        userAgent: req.get('user-agent') || 'unknown',
      });
      this.setAuthCookies(res, result);
      return { user: result.user, csrfToken: result.csrfToken };
    } catch (err) {
      this.clearAuthCookies(res);
      throw err;
    }
  }

  @Get('me')
  @UseGuards(PortalAuthGuard)
  @ApiOperation({ summary: 'Get authenticated portal session summary' })
  me(@Req() req: AuthenticatedPortalRequest) {
    const u = req.portalUser!;
    return {
      id: u.sub,
      mobileMasked: maskMobile(u.mobile),
      role: u.role,
      sessionId: u.sid,
    };
  }

  @Get('sessions')
  @UseGuards(PortalAuthGuard)
  @ApiOperation({ summary: 'List active portal sessions for current user' })
  listSessions(@Req() req: AuthenticatedPortalRequest) {
    return this.authService.listSessions(req.portalUser!.sub, req.portalUser!.sid);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(PortalAuthGuard, PortalCsrfGuard)
  @ApiOperation({ summary: 'Revoke current portal session and clear cookies' })
  async logout(
    @Req() req: AuthenticatedPortalRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.logoutCurrentSession(req.portalUser!.sub, req.portalUser!.sid, {
      ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
      userAgent: req.get('user-agent') || 'unknown',
    });
    this.clearAuthCookies(res);
    return { loggedOut: true };
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.OK)
  @UseGuards(PortalAuthGuard, PortalCsrfGuard)
  @ApiOperation({ summary: 'Revoke all active portal sessions everywhere and clear cookies' })
  async logoutAll(
    @Req() req: AuthenticatedPortalRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.logoutAllSessions(req.portalUser!.sub, {
      ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
      userAgent: req.get('user-agent') || 'unknown',
    });
    this.clearAuthCookies(res);
    return { loggedOutEverywhere: true };
  }
}
