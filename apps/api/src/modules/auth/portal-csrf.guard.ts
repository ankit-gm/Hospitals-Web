import crypto from 'node:crypto';
import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

@Injectable()
export class PortalCsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (!MUTATION_METHODS.has(req.method.toUpperCase())) {
      return true;
    }

    const cookies = (req.cookies || {}) as Record<string, string | undefined>;
    // Only enforce CSRF double-submit check when cookie authentication is present
    if (!cookies.access_token && !cookies.refresh_token) {
      return true;
    }

    const cookieToken = cookies.csrf_token;
    const headerTokenRaw = req.headers['x-csrf-token'];
    const headerToken = Array.isArray(headerTokenRaw) ? headerTokenRaw[0] : headerTokenRaw;

    if (!cookieToken || !headerToken || cookieToken.length !== headerToken.length) {
      throw new ForbiddenException('Missing or invalid CSRF token');
    }

    if (!crypto.timingSafeEqual(Buffer.from(cookieToken), Buffer.from(headerToken))) {
      throw new ForbiddenException('CSRF token mismatch');
    }

    return true;
  }
}
