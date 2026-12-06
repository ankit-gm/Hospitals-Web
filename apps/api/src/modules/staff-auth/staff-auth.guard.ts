import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { STAFF_ROLE_PERMISSIONS, StaffPermission, StaffRole } from '@hospital-website/shared';
import { PrismaService } from '../../prisma/prisma.service';
import {
  STAFF_ACCESS_COOKIE,
  StaffAccessJwtPayload,
  StaffAuthService,
} from './staff-auth.service';
import { STAFF_PERMISSIONS_KEY, STAFF_ROLES_KEY } from './staff-permissions.decorator';

export interface AuthenticatedStaffRequest extends Request {
  staffUser?: StaffAccessJwtPayload;
}

@Injectable()
export class StaffAuthGuard implements CanActivate {
  constructor(
    private readonly staffAuthService: StaffAuthService,
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedStaffRequest>();
    const cookies = (req.cookies || {}) as Record<string, string | undefined>;
    const cookieToken = cookies[STAFF_ACCESS_COOKIE];
    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;

    const token = cookieToken || bearerToken;
    if (!token) {
      throw new UnauthorizedException('Staff authentication required');
    }

    const payload = this.staffAuthService.verifyStaffAccessToken(token);
    const revoked = await this.staffAuthService.isStaffSessionRevoked(payload);
    if (revoked) {
      throw new UnauthorizedException('Staff session has been revoked');
    }

    let effectiveRole = payload.role;
    if (process.env.SKIP_DB_CONNECT !== 'true') {
      const session = await this.prisma.staffSession.findUnique({
        where: { id: payload.sid },
        select: {
          revokedAt: true,
          expiresAt: true,
          staffUser: { select: { isActive: true, totpEnabled: true, role: true } },
        },
      });
      if (
        !session ||
        session.revokedAt !== null ||
        session.expiresAt <= new Date() ||
        !session.staffUser.isActive ||
        !session.staffUser.totpEnabled
      ) {
        throw new UnauthorizedException('Staff session expired, revoked, or 2FA incomplete');
      }
      effectiveRole = session.staffUser.role as unknown as StaffRole;
    }

    const requiredRoles = this.reflector.getAllAndOverride<StaffRole[] | undefined>(
      STAFF_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (requiredRoles && requiredRoles.length > 0 && !requiredRoles.includes(effectiveRole)) {
      throw new ForbiddenException(
        `Staff role ${effectiveRole} lacks required role (${requiredRoles.join(', ')})`,
      );
    }

    const requiredPermissions = this.reflector.getAllAndOverride<StaffPermission[] | undefined>(
      STAFF_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    const granted = STAFF_ROLE_PERMISSIONS[effectiveRole] || [];
    if (
      requiredPermissions &&
      requiredPermissions.length > 0 &&
      !requiredPermissions.every((perm) => granted.includes(perm))
    ) {
      throw new ForbiddenException(
        `Staff role ${effectiveRole} lacks required permission(s): ${requiredPermissions.join(', ')}`,
      );
    }

    req.staffUser = {
      ...payload,
      role: effectiveRole,
      permissions: granted,
    };
    return true;
  }
}
