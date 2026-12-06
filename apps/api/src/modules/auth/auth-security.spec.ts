import 'reflect-metadata';
import { ForbiddenException, RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { ConfigService } from '@nestjs/config';
import { createCorsOriginValidator } from '../../common/security/http-security.config';
import { DpdpController } from '../dpdp/dpdp.controller';
import { PortalController } from '../portal/portal.controller';
import { TeleconsultController } from '../teleconsult/teleconsult.controller';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PortalCsrfGuard } from './portal-csrf.guard';

describe('Cookie Flags, CSRF Coverage & Production Origin Security', () => {
  it('sets httpOnly, Secure (in production), and SameSite=Lax flags on session cookies', async () => {
    const config = {
      get: jest.fn((key: string, fallback?: string) => {
        if (key === 'NODE_ENV') return 'production';
        return fallback;
      }),
    } as unknown as ConfigService;

    const authService = {
      verifyLoginOtp: jest.fn().mockResolvedValue({
        user: { id: 'u1', mobileMasked: '+91XXXXX1001', role: 'PATIENT', preferredLocale: 'en' },
        accessToken: 'acc.jwt.tok',
        refreshToken: 'ref.jwt.tok',
        csrfToken: 'csrf-tok',
        accessMaxAgeMs: 900_000,
        refreshMaxAgeMs: 604_800_000,
      }),
    } as unknown as AuthService;

    const controller = new AuthController(authService, config);
    const cookieCalls: Array<{ name: string; opts: Record<string, any> }> = [];
    const res = {
      cookie: jest.fn((name: string, _val: string, opts: Record<string, any>) => {
        cookieCalls.push({ name, opts });
      }),
    } as any;

    await controller.verifyOtp(
      { mobile: '+919819901001', otp: '123456', dpdpConsent: true },
      { ip: '127.0.0.1', socket: {}, get: () => 'jest' } as any,
      res,
    );

    const acc = cookieCalls.find((c) => c.name === 'access_token')!;
    const ref = cookieCalls.find((c) => c.name === 'refresh_token')!;
    const csrf = cookieCalls.find((c) => c.name === 'csrf_token')!;

    expect(acc.opts).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
    expect(ref.opts).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/api/v1/auth',
    });
    expect(csrf.opts).toMatchObject({ httpOnly: false, secure: true, sameSite: 'lax', path: '/' });
  });

  it('applies PortalCsrfGuard to every state-changing portal, teleconsult, DPDP, and authenticated auth route', () => {
    const controllers: Array<{ cls: any; exemptPublicMethods?: string[] }> = [
      { cls: AuthController, exemptPublicMethods: ['requestOtp', 'verifyOtp'] },
      { cls: PortalController },
      { cls: TeleconsultController },
      { cls: DpdpController },
    ];

    const stateMethods = new Set([
      RequestMethod.POST,
      RequestMethod.PUT,
      RequestMethod.PATCH,
      RequestMethod.DELETE,
    ]);

    for (const { cls, exemptPublicMethods = [] } of controllers) {
      const classGuards: any[] = Reflect.getMetadata(GUARDS_METADATA, cls) || [];
      for (const prop of Object.getOwnPropertyNames(cls.prototype)) {
        if (prop === 'constructor' || exemptPublicMethods.includes(prop)) continue;
        const handler = cls.prototype[prop];
        const httpMethod = Reflect.getMetadata(METHOD_METADATA, handler);
        if (!stateMethods.has(httpMethod)) continue;

        const methodGuards: any[] = Reflect.getMetadata(GUARDS_METADATA, handler) || [];
        const allGuards = [...classGuards, ...methodGuards];
        expect(allGuards).toContain(PortalCsrfGuard);
      }
    }

    // Functional CSRF guard check
    const guard = new PortalCsrfGuard();
    expect(() =>
      guard.canActivate({
        switchToHttp: () => ({
          getRequest: () => ({
            method: 'POST',
            cookies: { access_token: 'jwt', csrf_token: 'expected' },
            headers: { 'x-csrf-token': 'wrong' },
          }),
        }),
      } as any),
    ).toThrow(ForbiddenException);
  });

  it('enforces strict Origin allow-list in NODE_ENV=production', () => {
    const validator = createCorsOriginValidator({
      NODE_ENV: 'production',
      WEB_ORIGIN: 'https://apollomemorial.in',
      ALLOWED_ORIGINS: 'https://www.apollomemorial.in',
    });

    const check = (origin?: string) =>
      new Promise<boolean>((resolve, reject) => {
        validator(origin, (err, allow) => {
          if (err) reject(err);
          else resolve(Boolean(allow));
        });
      });

    return Promise.all([
      expect(check('https://apollomemorial.in')).resolves.toBe(true),
      expect(check('https://www.apollomemorial.in')).resolves.toBe(true),
      expect(check('https://evil.example.com')).rejects.toThrow(/blocked by CORS policy/),
      expect(check(undefined)).resolves.toBe(false),
    ]);
  });
});
