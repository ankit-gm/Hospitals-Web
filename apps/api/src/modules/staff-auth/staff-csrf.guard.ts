import crypto from 'node:crypto';
import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

@Injectable()
export class StaffCsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (!MUTATION_METHODS.has(req.method.toUpperCase())) {
      return true;
    }

    const cookies = (req.cookies || {}) as Record<string, string | undefined>;
    // Enforce CSRF double-submit check whenever staff auth cookies are used
    if (!cookies.staff_access_token && !cookies.staff_refresh_token) {
      return true;
    }

    const cookieToken = cookies.staff_csrf_token;
    const headerTokenRaw = req.headers['x-csrf-token'];
    const headerToken = Array.isArray(headerTokenRaw) ? headerTokenRaw[0] : headerTokenRaw;

    if (!cookieToken || !headerToken || cookieToken.length !== headerToken.length) {
      throw new ForbiddenException('Missing or invalid staff CSRF token');
    }

    if (!crypto.timingSafeEqual(Buffer.from(cookieToken), Buffer.from(headerToken))) {
      throw new ForbiddenException('Staff CSRF token mismatch');
    }

    return true;
  }
}
