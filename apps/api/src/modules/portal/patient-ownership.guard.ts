import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedPortalRequest } from '../auth/portal-auth.guard';

@Injectable()
export class PatientOwnershipGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedPortalRequest>();
    const portalUser = req.portalUser;
    const rawParam = req.params?.patientId;
    const patientId =
      typeof rawParam === 'string'
        ? rawParam
        : typeof req.query?.patientId === 'string'
          ? req.query.patientId
          : typeof (req.body as Record<string, unknown> | undefined)?.patientId === 'string'
            ? ((req.body as Record<string, unknown>).patientId as string)
            : undefined;

    if (!portalUser?.sub || !patientId) {
      throw new ForbiddenException('Missing patient ownership context');
    }

    const link = await this.prisma.patientLink.findUnique({
      where: {
        portalUserId_hmsPatientId: {
          portalUserId: portalUser.sub,
          hmsPatientId: patientId,
        },
      },
      select: { id: true, hmsPatientId: true },
    });

    if (!link) {
      await this.prisma.websiteAuditLog
        .create({
          data: {
            actorId: portalUser.sub,
            actorType: 'PATIENT',
            action: 'IDOR_ATTEMPT_BLOCKED',
            resourceType: 'PatientLink',
            resourceId: String(patientId),
            ipAddress: req.ip || req.socket?.remoteAddress || 'unknown',
            userAgent: req.get('user-agent') || 'unknown',
            metadata: { endpoint: req.originalUrl || req.url },
          },
        })
        .catch(() => undefined);

      throw new ForbiddenException('Access denied: patient profile is not linked to your account');
    }

    return true;
  }
}
