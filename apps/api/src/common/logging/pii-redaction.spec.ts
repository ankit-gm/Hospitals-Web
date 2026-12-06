import { PassThrough } from 'node:stream';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import pinoHttp from 'pino-http';
import { PINO_REDACT_CONFIG } from './pino-redact';
import { NotificationProvidersService } from '../../modules/notifications/notification-providers';

describe('PHI / PII Log Redaction', () => {
  it('redacts sensitive patient and auth fields via Pino redact configuration', () => {
    const chunks: string[] = [];
    const stream = new PassThrough();
    stream.on('data', (chunk: Buffer) => chunks.push(chunk.toString('utf8')));

    const httpLogger = pinoHttp(
      {
        level: 'info',
        redact: PINO_REDACT_CONFIG,
      },
      stream,
    );

    httpLogger.logger.info({
      req: {
        method: 'POST',
        url: '/api/v1/bookings',
        headers: {
          authorization: 'Bearer secret-jwt',
          cookie: 'refresh_token=secret-cookie',
        },
        body: {
          firstName: 'Aarav',
          lastName: 'Sharma',
          mobile: '+919876543210',
          otp: '123456',
          uhid: 'UHID-2026-000123',
          dateOfBirth: '1990-05-14',
          aadhaar: '123456789012',
          abhaId: '12-3456-7890-1234',
          bookingOtpToken: 'signed.otp.token',
          reason: 'Chest check-up',
        },
      },
      res: {
        headers: {
          'set-cookie': ['session=abc; HttpOnly'],
        },
      },
    });

    const output = chunks.join('');
    expect(output).toContain('[REDACTED]');
    expect(output).not.toContain('Aarav');
    expect(output).not.toContain('Sharma');
    expect(output).not.toContain('9876543210');
    expect(output).not.toContain('123456');
    expect(output).not.toContain('UHID-2026-000123');
    expect(output).not.toContain('1990-05-14');
    expect(output).not.toContain('123456789012');
    expect(output).not.toContain('12-3456-7890-1234');
    expect(output).not.toContain('signed.otp.token');
    expect(output).not.toContain('secret-jwt');
    expect(output).not.toContain('secret-cookie');
  });

  it('masks mobile numbers and omits OTP variables in sandbox notification logs', async () => {
    const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    try {
      const config = { get: (_key: string, def?: string) => def ?? '' } as unknown as ConfigService;
      const providers = new NotificationProvidersService(config);

      await providers.sendSmsMsg91({
        mobileE164: '+919876543210',
        templateKey: 'BOOKING_OTP',
        variables: { otp: '654321' },
      });
      await providers.sendWhatsApp({
        mobileE164: '+919876543210',
        templateKey: 'APPOINTMENT_CONFIRMED',
        variables: { appointmentNumber: 'APT-2026-0001' },
      });

      const loggedText = logSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(loggedText).not.toContain('9876543210');
      expect(loggedText).not.toContain('654321');
      expect(loggedText).toContain('3210');
    } finally {
      logSpy.mockRestore();
    }
  });
});
