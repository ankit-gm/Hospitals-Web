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
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { DpdpRequestSchema, WithdrawConsentSchema } from '@hospital-website/shared';
import { AuthenticatedPortalRequest, PortalAuthGuard } from '../auth/portal-auth.guard';
import { PortalCsrfGuard } from '../auth/portal-csrf.guard';
import { DpdpService } from './dpdp.service';

@ApiTags('DPDP Privacy Center')
@Controller('portal/dpdp')
@UseGuards(PortalAuthGuard, PortalCsrfGuard)
export class DpdpController {
  constructor(private readonly dpdpService: DpdpService) {}

  @Get('overview')
  @ApiOperation({ summary: 'List user DPDP consents and data export/deletion requests' })
  overview(@Req() req: AuthenticatedPortalRequest) {
    return this.dpdpService.getOverview(req.portalUser!.sub);
  }

  @Post('consent/withdraw')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Withdraw consent for a DPDP purpose' })
  withdraw(@Body() body: unknown, @Req() req: AuthenticatedPortalRequest) {
    const parsed = WithdrawConsentSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    return this.dpdpService.withdrawConsent(req.portalUser!.sub, parsed.data, {
      ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
      userAgent: req.get('user-agent') || 'unknown',
    });
  }

  @Post('export')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate DPDP personal portal data export bundle' })
  exportData(@Body() body: unknown, @Req() req: AuthenticatedPortalRequest) {
    const parsed = DpdpRequestSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException('Invalid request payload');
    }
    return this.dpdpService.requestAndGenerateExport(req.portalUser!.sub, parsed.data, {
      ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
      userAgent: req.get('user-agent') || 'unknown',
    });
  }

  @Post('delete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Submit DPDP account erasure request and revoke all sessions' })
  async requestDeletion(
    @Body() body: unknown,
    @Req() req: AuthenticatedPortalRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const parsed = DpdpRequestSchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException('Invalid request payload');
    }
    const result = await this.dpdpService.requestDeletion(req.portalUser!.sub, parsed.data, {
      ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
      userAgent: req.get('user-agent') || 'unknown',
    });
    res.clearCookie('access_token', { path: '/' });
    res.clearCookie('refresh_token', { path: '/api/v1/auth' });
    res.clearCookie('csrf_token', { path: '/' });
    return result;
  }
}
