import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CaptchaService } from '../../common/captcha/captcha.service';
import { RedisService } from '../../common/redis/redis.service';
import { HmsAdapter } from '../hms-adapter/hms-adapter.interface';
import { NotificationProvidersService } from '../notifications/notification-providers';
import { NotificationsService } from '../notifications/notifications.service';
import { PublicService } from '../public/public.service';
import { BookingsService } from './bookings.service';

describe('OTP Security & New vs Existing Patient Uniformity', () => {
  const createHarness = (opts: { nodeEnv?: string; sandboxMode?: string; patientMatches?: boolean } = {}) => {
    const config = {
      get: jest.fn((key: string, fallback?: string) => {
        if (key === 'NODE_ENV') return opts.nodeEnv ?? 'test';
        if (key === 'OTP_SANDBOX_MODE') return opts.sandboxMode ?? 'true';
        if (key === 'CAPTCHA_MODE') return 'dev';
        if (key === 'OTP_HASH_SECRET') return 'otp-unit-test-secret';
        return fallback;
      }),
    } as unknown as ConfigService;

    process.env.SKIP_DB_CONNECT = 'true';
    const redis = new RedisService(config);

    const slotLocks = new Map<string, any>();
    const otpChallenges: any[] = [];
    const bookingIntents = new Map<string, any>();

    const prisma: any = {
      slotLock: {
        findUnique: jest.fn(async ({ where }: any) => slotLocks.get(where.lockToken) ?? null),
        create: jest.fn(async ({ data }: any) => {
          const rec = { id: `lock-${slotLocks.size + 1}`, ...data };
          slotLocks.set(data.lockToken, rec);
          return rec;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          for (const [k, v] of slotLocks.entries()) {
            if (v.id === where.id) {
              const updated = { ...v, ...data };
              slotLocks.set(k, updated);
              return updated;
            }
          }
          return null;
        }),
      },
      otpChallenge: {
        findFirst: jest.fn(async ({ where }: any) => {
          if (where.lockedUntil) {
            return (
              [...otpChallenges]
                .reverse()
                .find((c) => c.mobileE164 === where.mobileE164 && c.lockedUntil && c.lockedUntil > where.lockedUntil.gt) ??
              null
            );
          }
          return (
            [...otpChallenges]
              .reverse()
              .find((c) => c.mobileE164 === where.mobileE164 && !c.consumedAt) ?? null
          );
        }),
        create: jest.fn(async ({ data }: any) => {
          const rec = { id: `otp-${otpChallenges.length + 1}`, attempts: 0, consumedAt: null, lockedUntil: null, ...data };
          otpChallenges.push(rec);
          return rec;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const found = otpChallenges.find((c) => c.id === where.id);
          if (found) Object.assign(found, data);
          return found;
        }),
      },
      portalUser: {
        upsert: jest.fn(async ({ where }: any) => ({ id: `pu-${where.mobileE164}`, mobileE164: where.mobileE164 })),
      },
      bookingIntent: {
        findUnique: jest.fn(async ({ where }: any) =>
          Array.from(bookingIntents.values()).find((b) => b.idempotencyKey === where.idempotencyKey) ?? null,
        ),
        create: jest.fn(async ({ data }: any) => {
          const rec = { id: `book-${bookingIntents.size + 1}`, ...data };
          bookingIntents.set(rec.id, rec);
          return rec;
        }),
      },
      consentRecord: { create: jest.fn().mockResolvedValue({}) },
      websiteAuditLog: { create: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn(async (cb: (tx: any) => Promise<any>) => cb(prisma)),
    };

    const hmsAdapter: HmsAdapter = {
      getDepartments: jest.fn().mockResolvedValue([]),
      getDoctors: jest.fn().mockResolvedValue([
        {
          id: 'doc-1',
          firstName: 'Marcus',
          lastName: 'Smith',
          departmentId: 'dept-card',
          departmentName: 'Cardiology',
          specialization: 'Cardiology',
          qualification: 'MD',
          consultationFeeInr: 800,
        },
      ]),
      getSlots: jest.fn().mockResolvedValue({
        doctorId: 'doc-1',
        date: '2026-12-10',
        onLeave: false,
        leaveReason: null,
        slots: [{ startTime: '09:00', endTime: '09:15', branchId: 'branch-1', available: true }],
      }),
      getPatientByMobile: jest.fn().mockResolvedValue([]),
      getPatientByUhid: jest.fn().mockResolvedValue(null),
      createOrMatchPatient: jest.fn(async () =>
        opts.patientMatches === false
          ? { matched: false, patient: null }
          : {
              matched: true,
              patient: { id: 'pat-1', uhid: 'UHID-1', firstName: 'A', lastName: 'B', mobileMasked: '+91XXXXX01001' },
            },
      ),
      bookAppointment: jest.fn(async () => ({
        id: 'apt-1',
        appointmentNumber: 'APT-2026-0001',
        patientId: 'pat-1',
        doctorId: 'doc-1',
        departmentId: 'dept-card',
        branchId: 'branch-1',
        appointmentDate: '2026-12-10',
        startTime: '09:00',
        endTime: '09:15',
        status: 'CONFIRMED',
      })),
      rescheduleAppointment: jest.fn(),
      cancelAppointment: jest.fn(),
      getAppointmentsByPatient: jest.fn().mockResolvedValue([]),
      getPatientVisits: jest.fn().mockResolvedValue([]),
      getPatientPrescriptions: jest.fn().mockResolvedValue([]),
      getPatientLabResults: jest.fn().mockResolvedValue([]),
      getPatientRadiologyReports: jest.fn().mockResolvedValue([]),
      getPatientRadiologyAttachment: jest.fn(),
      getPatientInvoices: jest.fn().mockResolvedValue([]),
      recordInvoicePayment: jest.fn(),
    };

    const service = new BookingsService(
      prisma as any,
      redis,
      new CaptchaService(config),
      config,
      {
        sendBookingEvent: jest.fn().mockResolvedValue(undefined),
        scheduleReminders: jest.fn().mockResolvedValue({ scheduledJobIds: [] }),
        cancelReminders: jest.fn().mockResolvedValue([]),
      } as unknown as NotificationsService,
      {
        sendSmsMsg91: jest.fn().mockResolvedValue({ providerMessageId: 'sms-1', mode: 'sandbox' }),
      } as unknown as NotificationProvidersService,
      { getDoctors: jest.fn().mockResolvedValue({ items: [] }) } as unknown as PublicService,
      hmsAdapter,
    );

    return { service, otpChallenges, slotLocks };
  };

  it('stores only HMAC-hashed OTPs (never raw OTP) and enforces single-use + expiry', async () => {
    const { service, otpChallenges } = createHarness();
    await service.requestBookingOtp({ mobile: '+919876543210', captchaToken: 'dev-captcha-pass' }, '10.0.0.1');

    expect(otpChallenges).toHaveLength(1);
    expect(otpChallenges[0].otpHash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(otpChallenges[0])).not.toContain('123456');

    const verified = await service.verifyBookingOtp({ mobile: '+919876543210', otp: '123456' });
    expect(verified.verified).toBe(true);

    // Same OTP challenge cannot be verified a second time (single-use)
    await expect(
      service.verifyBookingOtp({ mobile: '+919876543210', otp: '123456' }),
    ).rejects.toThrow(UnauthorizedException);

    // Expired OTP challenge rejected
    await service.requestBookingOtp({ mobile: '+919876543211', captchaToken: 'dev-captcha-pass' }, '10.0.0.2');
    otpChallenges[1].expiresAt = new Date(Date.now() - 1000);
    await expect(
      service.verifyBookingOtp({ mobile: '+919876543211', otp: '123456' }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('locks out OTP verification & requests after 5 failed attempts', async () => {
    const { service } = createHarness();
    await service.requestBookingOtp({ mobile: '+919876500001', captchaToken: 'dev-captcha-pass' }, '10.0.0.3');

    for (let i = 0; i < 5; i += 1) {
      await expect(
        service.verifyBookingOtp({ mobile: '+919876500001', otp: '000000' }),
      ).rejects.toThrow(UnauthorizedException);
    }

    await expect(
      service.verifyBookingOtp({ mobile: '+919876500001', otp: '123456' }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.requestBookingOtp({ mobile: '+919876500001', captchaToken: 'dev-captcha-pass' }, '10.0.0.3'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('enforces per-mobile and per-IP OTP request throttling', async () => {
    const { service } = createHarness();

    // Per-mobile limit is 5 within 60s across different IPs
    for (let i = 0; i < 5; i += 1) {
      await service.requestBookingOtp(
        { mobile: '+919811110001', captchaToken: 'dev-captcha-pass' },
        `10.0.1.${i}`,
      );
    }
    try {
      await service.requestBookingOtp(
        { mobile: '+919811110001', captchaToken: 'dev-captcha-pass' },
        '10.0.1.99',
      );
      throw new Error('Expected 429 per-mobile limit');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    }

    // Per-IP limit is 10 within 60s across different mobile numbers
    for (let i = 0; i < 10; i += 1) {
      await service.requestBookingOtp(
        { mobile: `+9198222200${String(i).padStart(2, '0')}`, captchaToken: 'dev-captcha-pass' },
        '192.168.50.10',
      );
    }
    try {
      await service.requestBookingOtp(
        { mobile: '+919822220099', captchaToken: 'dev-captcha-pass' },
        '192.168.50.10',
      );
      throw new Error('Expected 429 per-IP limit');
    } catch (err) {
      expect(err).toBeInstanceOf(HttpException);
      expect((err as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    }
  });

  it('binds verified bookingOtpToken to mobile and enforces single-use consumption', async () => {
    const { service } = createHarness();
    const lock = await service.acquireSlotLock({
      doctorId: 'doc-1',
      branchId: 'branch-1',
      date: '2026-12-10',
      startTime: '09:00',
      endTime: '09:15',
    });

    await service.requestBookingOtp({ mobile: '+919833330001', captchaToken: 'dev-captcha-pass' }, '10.0.2.1');
    const verified = await service.verifyBookingOtp({ mobile: '+919833330001', otp: '123456' });

    // Mismatched mobile cannot use token
    await expect(
      service.createBooking(
        {
          lockToken: lock.lockToken,
          ownerToken: lock.ownerToken,
          bookingOtpToken: verified.bookingOtpToken,
          departmentId: 'dept-card',
          doctorId: 'doc-1',
          branchId: 'branch-1',
          appointmentDate: '2026-12-10',
          startTime: '09:00',
          endTime: '09:15',
          mobile: '+919833339999',
          firstName: 'Aarav',
          lastName: 'Desai',
          reason: 'Consultation',
          payAtBooking: false,
          dpdpConsent: true,
        },
        'idem-mismatch-1',
        { ipAddress: '10.0.2.1', userAgent: 'jest' },
      ),
    ).rejects.toThrow(ForbiddenException);

    // Matching mobile consumes single-use token
    const booked = await service.createBooking(
      {
        lockToken: lock.lockToken,
        ownerToken: lock.ownerToken,
        bookingOtpToken: verified.bookingOtpToken,
        departmentId: 'dept-card',
        doctorId: 'doc-1',
        branchId: 'branch-1',
        appointmentDate: '2026-12-10',
        startTime: '09:00',
        endTime: '09:15',
        mobile: '+919833330001',
        firstName: 'Aarav',
        lastName: 'Desai',
        reason: 'Consultation',
        payAtBooking: false,
        dpdpConsent: true,
      },
      'idem-singleuse-1',
      { ipAddress: '10.0.2.1', userAgent: 'jest' },
    );
    expect(booked.status).toBe('CONFIRMED');

    // Reusing the same bookingOtpToken under a new Idempotency-Key fails
    const lock2 = await service.acquireSlotLock({
      doctorId: 'doc-1',
      branchId: 'branch-1',
      date: '2026-12-10',
      startTime: '09:00',
      endTime: '09:15',
    });
    await expect(
      service.createBooking(
        {
          lockToken: lock2.lockToken,
          ownerToken: lock2.ownerToken,
          bookingOtpToken: verified.bookingOtpToken,
          departmentId: 'dept-card',
          doctorId: 'doc-1',
          branchId: 'branch-1',
          appointmentDate: '2026-12-10',
          startTime: '09:00',
          endTime: '09:15',
          mobile: '+919833330001',
          firstName: 'Aarav',
          lastName: 'Desai',
          reason: 'Second attempt',
          payAtBooking: false,
          dpdpConsent: true,
        },
        'idem-singleuse-2',
        { ipAddress: '10.0.2.1', userAgent: 'jest' },
      ),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('refuses OTP_SANDBOX_MODE when NODE_ENV=production', async () => {
    const { service } = createHarness({ nodeEnv: 'production', sandboxMode: 'true' });
    await expect(
      service.requestBookingOtp({ mobile: '+919844440001', captchaToken: 'dev-captcha-pass' }, '10.0.3.1'),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('returns identical shape and comparable latency for new vs existing patients', async () => {
    const existingHarness = createHarness({ patientMatches: true });
    const newHarness = createHarness({ patientMatches: false });

    const tOtp0 = performance.now();
    const otpResExisting = await existingHarness.service.requestBookingOtp(
      { mobile: '+919819901001', captchaToken: 'dev-captcha-pass' },
      '10.0.4.1',
    );
    const otpMsExisting = performance.now() - tOtp0;

    const tOtp1 = performance.now();
    const otpResNew = await newHarness.service.requestBookingOtp(
      { mobile: '+919899998888', captchaToken: 'dev-captcha-pass' },
      '10.0.4.2',
    );
    const otpMsNew = performance.now() - tOtp1;

    expect(Object.keys(otpResExisting).sort()).toEqual(Object.keys(otpResNew).sort());
    expect(Math.abs(otpMsExisting - otpMsNew)).toBeLessThan(50);

    const [lockE, lockN] = await Promise.all([
      existingHarness.service.acquireSlotLock({
        doctorId: 'doc-1',
        branchId: 'branch-1',
        date: '2026-12-10',
        startTime: '09:00',
        endTime: '09:15',
      }),
      newHarness.service.acquireSlotLock({
        doctorId: 'doc-1',
        branchId: 'branch-1',
        date: '2026-12-10',
        startTime: '09:00',
        endTime: '09:15',
      }),
    ]);

    const tokE = (await existingHarness.service.verifyBookingOtp({ mobile: '+919819901001', otp: '123456' }))
      .bookingOtpToken;
    const tokN = (await newHarness.service.verifyBookingOtp({ mobile: '+919899998888', otp: '123456' }))
      .bookingOtpToken;

    const tB0 = performance.now();
    const bookExisting = await existingHarness.service.createBooking(
      {
        lockToken: lockE.lockToken,
        ownerToken: lockE.ownerToken,
        bookingOtpToken: tokE,
        departmentId: 'dept-card',
        doctorId: 'doc-1',
        branchId: 'branch-1',
        appointmentDate: '2026-12-10',
        startTime: '09:00',
        endTime: '09:15',
        mobile: '+919819901001',
        firstName: 'John',
        lastName: 'Doe',
        reason: 'Checkup',
        payAtBooking: false,
        dpdpConsent: true,
      },
      'idem-shape-e',
      { ipAddress: '10.0.4.1', userAgent: 'jest' },
    );
    const msExisting = performance.now() - tB0;

    const tB1 = performance.now();
    const bookNew = await newHarness.service.createBooking(
      {
        lockToken: lockN.lockToken,
        ownerToken: lockN.ownerToken,
        bookingOtpToken: tokN,
        departmentId: 'dept-card',
        doctorId: 'doc-1',
        branchId: 'branch-1',
        appointmentDate: '2026-12-10',
        startTime: '09:00',
        endTime: '09:15',
        mobile: '+919899998888',
        firstName: 'Meera',
        lastName: 'Nair',
        reason: 'Checkup',
        payAtBooking: false,
        dpdpConsent: true,
      },
      'idem-shape-n',
      { ipAddress: '10.0.4.2', userAgent: 'jest' },
    );
    const msNew = performance.now() - tB1;

    expect(Object.keys(bookExisting).sort()).toEqual(Object.keys(bookNew).sort());
    expect(Math.abs(msExisting - msNew)).toBeLessThan(50);
  });
});
