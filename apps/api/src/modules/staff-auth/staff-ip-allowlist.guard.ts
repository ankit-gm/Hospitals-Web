import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

function normalizeIp(raw: string): string {
  const first = raw.split(',')[0]?.trim() || '';
  if (first === '::1') return '127.0.0.1';
  if (first.startsWith('::ffff:')) return first.slice(7);
  return first;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
}

function ipMatchesRule(ip: string, rule: string): boolean {
  const cleanRule = normalizeIp(rule);
  if (!cleanRule) return false;
  if (!cleanRule.includes('/')) {
    return ip === cleanRule;
  }
  const [network, prefixStr] = cleanRule.split('/');
  const prefix = Number(prefixStr);
  const netInt = network ? ipv4ToInt(network) : null;
  const ipInt = ipv4ToInt(ip);
  if (netInt === null || ipInt === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    return false;
  }
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (netInt & mask);
}

@Injectable()
export class StaffIpAllowlistGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const rawAllowlist = this.configService.get<string>('ADMIN_IP_ALLOWLIST', '').trim();
    if (!rawAllowlist) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    const clientIp = normalizeIp(req.ip || req.socket?.remoteAddress || '');
    const allowedRules = rawAllowlist
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const matched = allowedRules.some((rule) => ipMatchesRule(clientIp, rule));
    if (!matched) {
      throw new ForbiddenException('Admin access denied from non-allowlisted IP address');
    }
    return true;
  }
}
