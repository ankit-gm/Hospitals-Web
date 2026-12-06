import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GenerateReportPdfInput, LinkFamilyMemberInput, maskMobile } from '@hospital-website/shared';
import { RedisService } from '../../common/redis/redis.service';
import { PrismaService } from '../../prisma/prisma.service';
import { HMS_ADAPTER_TOKEN, HmsAdapter } from '../hms-adapter/hms-adapter.interface';
import { buildEphemeralReportPdf } from './pdf-builder';
import { ReportStorageService } from './report-storage.service';

@Injectable()
export class PortalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly reportStorage: ReportStorageService,
    @Inject(HMS_ADAPTER_TOKEN) private readonly hmsAdapter: HmsAdapter,
  ) {}

  async getFamilyProfiles(portalUserId: string) {
    return this.prisma.patientLink.findMany({
      where: { portalUserId },
      orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        hmsPatientId: true,
        hmsUhid: true,
        abhaId: true,
        displayName: true,
        relationship: true,
        isPrimary: true,
        verifiedAt: true,
      },
    });
  }

  /**
   * Verifies a family member link against HMS using UHID + the full mobile number on record.
   * Rate-limited per portal user and audit logged cleanly.
   */
  async linkFamilyMember(
    portalUserId: string,
    dto: LinkFamilyMemberInput,
    meta: { ipAddress: string; userAgent: string },
  ) {
    const attemptCount = await this.redis.incrementWithTtl(
      `family_link_attempts:${portalUserId}`,
      15 * 60,
    );
    if (attemptCount > 5) {
      throw new HttpException(
        'Too many family linking attempts. Please wait 15 minutes.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const byMobile = await this.hmsAdapter.getPatientByMobile(dto.mobile);
    const matched = byMobile.find(
      (p) => p.uhid.toUpperCase() === dto.uhid.trim().toUpperCase(),
    );

    if (!matched) {
      await this.prisma.websiteAuditLog.create({
        data: {
          actorId: portalUserId,
          actorType: 'PATIENT',
          action: 'FAMILY_LINK_FAILED',
          resourceType: 'PatientLink',
          resourceId: dto.uhid.toUpperCase(),
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { mobileMasked: maskMobile(dto.mobile) },
        },
      });
      throw new ForbiddenException('UHID and mobile number on record do not match');
    }

    const link = await this.prisma.patientLink.upsert({
      where: {
        portalUserId_hmsPatientId: {
          portalUserId,
          hmsPatientId: matched.id,
        },
      },
      update: {
        displayName: dto.displayName || `${matched.firstName} ${matched.lastName}`,
        relationship: dto.relationship,
        hmsUhid: matched.uhid,
      },
      create: {
        portalUserId,
        hmsPatientId: matched.id,
        hmsUhid: matched.uhid,
        displayName: dto.displayName || `${matched.firstName} ${matched.lastName}`,
        relationship: dto.relationship,
        isPrimary: false,
      },
    });

    await this.prisma.websiteAuditLog.create({
      data: {
        actorId: portalUserId,
        actorType: 'PATIENT',
        action: 'FAMILY_LINK_VERIFIED',
        resourceType: 'PatientLink',
        resourceId: link.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          hmsPatientId: matched.id,
          relationship: dto.relationship,
        },
      },
    });

    return link;
  }

  async unlinkFamilyMember(
    portalUserId: string,
    linkId: string,
    meta: { ipAddress: string; userAgent: string },
  ) {
    const existing = await this.prisma.patientLink.findUnique({ where: { id: linkId } });
    if (!existing || existing.portalUserId !== portalUserId) {
      throw new NotFoundException('Family profile link not found');
    }
    if (existing.isPrimary) {
      throw new BadRequestException('Primary profile link cannot be removed');
    }

    await this.prisma.patientLink.delete({ where: { id: linkId } });
    await this.prisma.websiteAuditLog.create({
      data: {
        actorId: portalUserId,
        actorType: 'PATIENT',
        action: 'FAMILY_LINK_REMOVED',
        resourceType: 'PatientLink',
        resourceId: linkId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });
  }

  getAppointments(patientId: string) {
    return this.hmsAdapter.getAppointmentsByPatient(patientId);
  }

  getVisits(patientId: string) {
    return this.hmsAdapter.getPatientVisits(patientId);
  }

  getPrescriptions(patientId: string) {
    return this.hmsAdapter.getPatientPrescriptions(patientId);
  }

  getLabResults(patientId: string) {
    return this.hmsAdapter.getPatientLabResults(patientId);
  }

  getRadiologyReports(patientId: string) {
    return this.hmsAdapter.getPatientRadiologyReports(patientId);
  }

  async getRadiologyAttachment(patientId: string, attachmentId: string) {
    const attachment = await this.hmsAdapter.getPatientRadiologyAttachment(patientId, attachmentId);
    if (!attachment) {
      throw new NotFoundException('Radiology attachment not found for selected patient');
    }
    return attachment;
  }

  getInvoices(patientId: string) {
    return this.hmsAdapter.getPatientInvoices(patientId);
  }

  async getInvoiceById(patientId: string, invoiceId: string) {
    const invoices = await this.hmsAdapter.getPatientInvoices(patientId);
    const inv = invoices.find((i) => i.id === invoiceId);
    if (!inv) {
      throw new NotFoundException('Invoice not found for selected patient');
    }
    return inv;
  }

  async createEphemeralReportPdf(params: {
    portalUserId: string;
    patientId: string;
    dto: GenerateReportPdfInput;
    publicBaseUrl: string;
    meta: { ipAddress: string; userAgent: string };
  }) {
    let title = 'Clinical Report';
    let subtitle = '';
    let lines: string[] = [];
    let fileName = 'report.pdf';

    if (params.dto.type === 'prescription') {
      const list = await this.hmsAdapter.getPatientPrescriptions(params.patientId);
      const rx = list.find((r) => r.id === params.dto.recordId);
      if (!rx) {
        throw new NotFoundException('Prescription not found for selected patient');
      }
      title = `Prescription ${rx.prescriptionNumber}`;
      subtitle = `${rx.doctorName} | Status: ${rx.status} | Encounter: ${rx.encounterNumber}`;
      lines = rx.items.map(
        (it, idx) =>
          `${idx + 1}. ${it.medicineName} ${it.strength} - ${it.dosage} (${it.frequency}) x ${it.duration}`,
      );
      fileName = `prescription-${rx.prescriptionNumber}.pdf`;
    } else if (params.dto.type === 'lab') {
      const orders = await this.hmsAdapter.getPatientLabResults(params.patientId);
      const order = orders.find((o) => o.id === params.dto.recordId);
      if (!order) {
        throw new NotFoundException('Lab report not found for selected patient');
      }
      title = `Laboratory Report ${order.orderNumber}`;
      subtitle = `Status: ${order.status} | Ordered: ${order.orderedAt}`;
      lines = order.tests.map((t) => {
        const val = t.result
          ? `${t.result.numericValue ?? t.result.textValue ?? 'Pending'} ${t.result.unit ?? ''} (Ref: ${t.result.referenceRange ?? '-'}) [${t.result.flag}]`
          : 'Result pending verification';
        return `${t.testName} (${t.testCode}): ${val}`;
      });
      fileName = `lab-${order.orderNumber}.pdf`;
    } else {
      const reports = await this.hmsAdapter.getPatientRadiologyReports(params.patientId);
      const rad = reports.find((r) => r.id === params.dto.recordId);
      if (!rad) {
        throw new NotFoundException('Radiology report not found for selected patient');
      }
      title = `Radiology Report ${rad.orderNumber}`;
      subtitle = `${rad.testName} (${rad.modality} - ${rad.bodyPart}) | ${rad.status}`;
      lines = rad.report
        ? [
            `Radiologist: ${rad.report.radiologistName}`,
            `Findings: ${rad.report.findings}`,
            `Impression: ${rad.report.impression}`,
            `Recommendations: ${rad.report.recommendations ?? 'None'}`,
          ]
        : ['Report awaiting radiologist verification'];
      fileName = `radiology-${rad.orderNumber}.pdf`;
    }

    const pdfBuffer = await buildEphemeralReportPdf({ title, subtitle, lines });
    const stored = await this.reportStorage.storeEphemeralPdf({
      pdfBuffer,
      fileName,
      publicBaseUrl: params.publicBaseUrl,
    });

    await this.prisma.websiteAuditLog.create({
      data: {
        actorId: params.portalUserId,
        actorType: 'PATIENT',
        action: 'PORTAL_REPORT_PDF_SIGNED',
        resourceType: params.dto.type,
        resourceId: params.dto.recordId,
        ipAddress: params.meta.ipAddress,
        userAgent: params.meta.userAgent,
        metadata: { storageBackend: stored.storageBackend, ttlSeconds: stored.expiresInSeconds },
      },
    });

    return stored;
  }
}
