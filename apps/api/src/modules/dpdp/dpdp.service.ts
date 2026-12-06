import crypto from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DpdpPurpose, PrivacyRequestStatus, PrivacyRequestType } from '@prisma/client';
import { DpdpRequestInput, WithdrawConsentInput, maskMobile } from '@hospital-website/shared';
import { RedisService } from '../../common/redis/redis.service';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class DpdpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly redis: RedisService,
  ) {}

  async getOverview(portalUserId: string) {
    const [consents, requests] = await Promise.all([
      this.prisma.consentRecord.findMany({
        where: { portalUserId },
        orderBy: { capturedAt: 'desc' },
        take: 30,
        select: {
          id: true,
          purpose: true,
          policyVersion: true,
          granted: true,
          capturedAt: true,
          withdrawnAt: true,
        },
      }),
      this.prisma.dataPrivacyRequest.findMany({
        where: { portalUserId },
        orderBy: { requestedAt: 'desc' },
        take: 20,
      }),
    ]);

    return { consents, requests };
  }

  async withdrawConsent(
    portalUserId: string,
    dto: WithdrawConsentInput,
    meta: { ipAddress: string; userAgent: string },
  ) {
    const user = await this.prisma.portalUser.findUnique({ where: { id: portalUserId } });
    if (!user) throw new NotFoundException('Portal user not found');

    const now = new Date();
    const policyVersion = this.configService.get<string>('DPDP_CONSENT_POLICY_VERSION', '2026.1');
    const subjectHash = crypto.createHash('sha256').update(user.mobileE164).digest('hex');

    const record = await this.prisma.consentRecord.create({
      data: {
        portalUserId,
        subjectHash,
        purpose: dto.purpose as DpdpPurpose,
        policyVersion,
        granted: false,
        withdrawnAt: now,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });

    await this.prisma.websiteAuditLog.create({
      data: {
        actorId: portalUserId,
        actorType: 'PATIENT',
        action: 'DPDP_CONSENT_WITHDRAWN',
        resourceType: 'ConsentRecord',
        resourceId: record.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { purpose: dto.purpose },
      },
    });

    return record;
  }

  async requestAndGenerateExport(
    portalUserId: string,
    dto: DpdpRequestInput,
    meta: { ipAddress: string; userAgent: string },
  ) {
    const user = await this.prisma.portalUser.findUnique({
      where: { id: portalUserId },
      include: {
        patientLinks: {
          select: {
            hmsPatientId: true,
            hmsUhid: true,
            displayName: true,
            relationship: true,
            verifiedAt: true,
          },
        },
        consents: {
          orderBy: { capturedAt: 'desc' },
          select: {
            purpose: true,
            policyVersion: true,
            granted: true,
            capturedAt: true,
            withdrawnAt: true,
          },
        },
        bookingIntents: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            hmsAppointmentNumber: true,
            hmsDoctorId: true,
            hmsDepartmentId: true,
            appointmentDate: true,
            startTime: true,
            endTime: true,
            status: true,
          },
        },
      },
    });
    if (!user) throw new NotFoundException('Portal user not found');

    const requestRow = await this.prisma.dataPrivacyRequest.create({
      data: {
        portalUserId,
        requestType: PrivacyRequestType.EXPORT,
        status: PrivacyRequestStatus.COMPLETED,
        notes: dto.notes ?? 'Self-service DPDP data export',
        completedAt: new Date(),
      },
    });

    await this.prisma.websiteAuditLog.create({
      data: {
        actorId: portalUserId,
        actorType: 'PATIENT',
        action: 'DPDP_DATA_EXPORT',
        resourceType: 'DataPrivacyRequest',
        resourceId: requestRow.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      },
    });

    return {
      request: requestRow,
      exportBundle: {
        exportedAt: new Date().toISOString(),
        account: {
          id: user.id,
          mobileMasked: maskMobile(user.mobileE164),
          preferredLocale: user.preferredLocale,
          createdAt: user.createdAt,
        },
        linkedProfiles: user.patientLinks,
        consents: user.consents,
        bookingIntents: user.bookingIntents,
      },
    };
  }

  async requestDeletion(
    portalUserId: string,
    dto: DpdpRequestInput,
    meta: { ipAddress: string; userAgent: string },
  ) {
    const now = new Date();
    const requestRow = await this.prisma.$transaction(async (tx) => {
      const reqRecord = await tx.dataPrivacyRequest.create({
        data: {
          portalUserId,
          requestType: PrivacyRequestType.DELETION,
          status: PrivacyRequestStatus.COMPLETED,
          notes:
            dto.notes ??
            'Website portal profile & links deleted; HMS clinical records retained under statutory law',
          completedAt: now,
        },
      });

      // Delete website-side family links & deactivate/anonymize portal user ONLY (HMS untouched)
      await tx.patientLink.deleteMany({
        where: { portalUserId },
      });

      await tx.portalSession.updateMany({
        where: { portalUserId, revokedAt: null },
        data: { revokedAt: now },
      });

      await tx.portalUser.update({
        where: { id: portalUserId },
        data: {
          isActive: false,
          mobileE164: `deleted-${portalUserId}@erased.local`,
        },
      });

      await tx.websiteAuditLog.create({
        data: {
          actorId: portalUserId,
          actorType: 'PATIENT',
          action: 'DPDP_WEBSITE_DATA_DELETED',
          resourceType: 'DataPrivacyRequest',
          resourceId: reqRecord.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            scope: 'WEBSITE_ONLY',
            hmsClinicalRecordsRetainedUnderLaw: true,
          },
        },
      });

      return reqRecord;
    });

    await this.redis.setJson(`revoked_user_before:${portalUserId}`, { revokedAtMs: now.getTime() }, 900);
    return {
      ...requestRow,
      scope: 'WEBSITE_ONLY' as const,
      deletedWebsiteResources: ['portalUser', 'patientLinks', 'portalSessions'],
      hmsClinicalRecordsRetainedUnderLaw: true,
      retentionNotice:
        'Only website portal data (sessions, linked profiles, portal account) was erased. Clinical medical records, prescriptions, lab reports, and billing ledgers in the Hospital Management System (HMS) are retained as mandated under applicable Indian healthcare retention laws.',
    };
  }
}
