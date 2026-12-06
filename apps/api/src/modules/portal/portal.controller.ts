import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { GenerateReportPdfSchema, LinkFamilyMemberSchema } from '@hospital-website/shared';
import { AuthenticatedPortalRequest, PortalAuthGuard } from '../auth/portal-auth.guard';
import { PortalCsrfGuard } from '../auth/portal-csrf.guard';
import { PatientOwnershipGuard } from './patient-ownership.guard';
import { PortalService } from './portal.service';
import { ReportStorageService } from './report-storage.service';

@ApiTags('Patient Portal')
@Controller('portal')
export class PortalController {
  constructor(
    private readonly portalService: PortalService,
    private readonly reportStorage: ReportStorageService,
  ) {}

  @Get('family')
  @UseGuards(PortalAuthGuard)
  @ApiOperation({ summary: 'List verified HMS patient profiles linked to current portal user' })
  getFamilyProfiles(@Req() req: AuthenticatedPortalRequest) {
    return this.portalService.getFamilyProfiles(req.portalUser!.sub);
  }

  @Post('family/link')
  @UseGuards(PortalAuthGuard, PortalCsrfGuard)
  @ApiOperation({ summary: 'Verify and link a family member via UHID + mobile on HMS record' })
  linkFamily(@Body() body: unknown, @Req() req: AuthenticatedPortalRequest) {
    const parsed = LinkFamilyMemberSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }
    return this.portalService.linkFamilyMember(req.portalUser!.sub, parsed.data, {
      ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
      userAgent: req.get('user-agent') || 'unknown',
    });
  }

  @Delete('family/:linkId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(PortalAuthGuard, PortalCsrfGuard)
  @ApiOperation({ summary: 'Unlink non-primary family profile' })
  async unlinkFamily(@Param('linkId') linkId: string, @Req() req: AuthenticatedPortalRequest) {
    await this.portalService.unlinkFamilyMember(req.portalUser!.sub, linkId, {
      ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
      userAgent: req.get('user-agent') || 'unknown',
    });
  }

  @Get('patients/:patientId/appointments')
  @UseGuards(PortalAuthGuard, PatientOwnershipGuard)
  getAppointments(@Param('patientId') patientId: string) {
    return this.portalService.getAppointments(patientId);
  }

  @Get('patients/:patientId/visits')
  @UseGuards(PortalAuthGuard, PatientOwnershipGuard)
  getVisits(@Param('patientId') patientId: string) {
    return this.portalService.getVisits(patientId);
  }

  @Get('patients/:patientId/prescriptions')
  @UseGuards(PortalAuthGuard, PatientOwnershipGuard)
  getPrescriptions(@Param('patientId') patientId: string) {
    return this.portalService.getPrescriptions(patientId);
  }

  @Get('patients/:patientId/lab-results')
  @UseGuards(PortalAuthGuard, PatientOwnershipGuard)
  getLabResults(@Param('patientId') patientId: string) {
    return this.portalService.getLabResults(patientId);
  }

  @Get('patients/:patientId/radiology-reports')
  @UseGuards(PortalAuthGuard, PatientOwnershipGuard)
  getRadiologyReports(@Param('patientId') patientId: string) {
    return this.portalService.getRadiologyReports(patientId);
  }

  @Get('patients/:patientId/radiology-attachments/:attachmentId')
  @UseGuards(PortalAuthGuard, PatientOwnershipGuard)
  getRadiologyAttachment(
    @Param('patientId') patientId: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    return this.portalService.getRadiologyAttachment(patientId, attachmentId);
  }

  @Get('patients/:patientId/invoices')
  @UseGuards(PortalAuthGuard, PatientOwnershipGuard)
  getInvoices(@Param('patientId') patientId: string) {
    return this.portalService.getInvoices(patientId);
  }

  @Get('patients/:patientId/invoices/:invoiceId')
  @UseGuards(PortalAuthGuard, PatientOwnershipGuard)
  getInvoiceById(
    @Param('patientId') patientId: string,
    @Param('invoiceId') invoiceId: string,
  ) {
    return this.portalService.getInvoiceById(patientId, invoiceId);
  }

  @Post('patients/:patientId/reports/pdf')
  @HttpCode(HttpStatus.OK)
  @UseGuards(PortalAuthGuard, PortalCsrfGuard, PatientOwnershipGuard)
  @ApiOperation({ summary: 'Generate ephemeral PDF in BFF and return short-expiry signed download URL' })
  createPdf(
    @Param('patientId') patientId: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedPortalRequest,
  ) {
    const parsed = GenerateReportPdfSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: parsed.error.flatten().fieldErrors,
      });
    }

    const host = req.get('host') || 'localhost:4100';
    const proto = req.protocol || 'http';
    const publicBaseUrl = `${proto}://${host}/api/v1`;

    return this.portalService.createEphemeralReportPdf({
      portalUserId: req.portalUser!.sub,
      patientId,
      dto: parsed.data,
      publicBaseUrl,
      meta: {
        ipAddress: req.ip || req.socket.remoteAddress || 'unknown',
        userAgent: req.get('user-agent') || 'unknown',
      },
    });
  }

  @Get('reports/ephemeral/:token')
  @UseGuards(PortalAuthGuard)
  @ApiOperation({ summary: 'Single-use ephemeral PDF download (deletes immediately after download)' })
  async downloadEphemeralPdf(@Param('token') token: string, @Res() res: Response) {
    const { buffer, fileName } = await this.reportStorage.consumeEphemeralPdf(token);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.send(buffer);
  }
}
