import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { enterPortalAssertionContext } from '../../common/security/portal-assertion.context';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessJwtPayload, AuthService } from './auth.service';

export interface AuthenticatedPortalRequest extends Request {
  portalUser?: AccessJwtPayload;
}

@Injectable()
export class PortalAuthGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedPortalRequest>();
    const cookieToken = (req.cookies as Record<string, string> | undefined)?.access_token;
    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;

    const token = cookieToken || bearerToken;
    if (!token) {
      throw new UnauthorizedException('Authentication required');
    }

    const payload = this.authService.verifyAccessToken(token);
    const revoked = await this.authService.isSessionRevoked(payload);
    if (revoked) {
      throw new UnauthorizedException('Session has been revoked');
    }

    if (process.env.SKIP_DB_CONNECT !== 'true') {
      const session = await this.prisma.portalSession.findUnique({
        where: { id: payload.sid },
        select: { revokedAt: true, portalUser: { select: { isActive: true } } },
      });
      if (!session || session.revokedAt !== null || !session.portalUser.isActive) {
        throw new UnauthorizedException('Session is no longer active');
      }
    }

    req.portalUser = payload;
    enterPortalAssertionContext(payload.sub);
    return true;
  }
}
