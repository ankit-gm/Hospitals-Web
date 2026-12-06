import {
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SlotLockStatus } from '@prisma/client';
import { CaptchaService } from '../../common/captcha/captcha.service';
import { RedisService } from '../../common/redis/redis.service';
import { PrismaService } from '../../prisma/prisma.service';
import { MockHmsAdapter } from '../hms-adapter/mock-hms.adapter';
import { NotificationProvidersService } from '../notifications/notification-providers';
import { NotificationsService } from '../notifications/notifications.service';
import { PublicService } from '../public/public.service';
import { BookingsService } from './bookings.service';

describe('BookingsService (Locks, OTP Gate, Idempotency, Reminder Lifecycle)', () => {
  let redis: RedisService;
  let mockHms: MockHmsAdapter;
  let notifications: NotificationsService;
  let prisma: any;
  let service: BookingsService;

  beforeEach(() => {
    const config = {
      get: jest.fn((key: string, fallback?: string) => {
        if (key === 'OTP_SANDBOX_MODE') return 'true';
        if (key === 'CAPTCHA_MODE') return 'dev';
        if (key === 'OTP_HASH_SECRET') return 'test-otp-secret';
        return fallback;
      }),
    } as unknown as ConfigService;

    process.env.SKIP_DB_CONNECT = 'true';
    redis = new RedisService(config);
    mockHms = new MockHmsAdapter();

    notifications = {
      sendBookingEvent: jest.fn().mockResolvedValue(undefined),
      scheduleReminders: jest.fn().mockResolvedValue({ scheduledJobIds: ['r24', 'r2'] }),
      cancelReminders: jest.fn().mockResolvedValue(['r24', 'r2']),
    } as unknown as NotificationsService;

    const providers = {
      sendSmsMsg91: jest.fn().mockResolvedValue({ providerMessageId: 'sms-1', mode: 'sandbox' }),
    } as unknown as NotificationProvidersService;

    const publicService = {
      getDoctors: jest.fn().mockResolvedValue({ items: [] }),
    } as unknown as PublicService;

    const slotLocks = new Map<string, any>();
    const bookingIntents = new Map<string, any>();
    const otpChallenges: any[] = [];

    prisma = {
      slotLock: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(async ({ where }: any) => {
          return slotLocks.get(where.lockToken) ?? null;
        }),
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
          if (where.lockedUntil) return null;
          return [...otpChallenges].reverse().find((c) => c.mobileE164 === where.mobileE164 && !c.consumedAt) ?? null;
        }),
        create: jest.fn(async ({ data }: any) => {
          const rec = { id: `otp-${otpChallenges.length + 1}`, attempts: 0, consumedAt: null, ...data };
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
        upsert: jest.fn().mockResolvedValue({ id: 'pu-1', mobileE164: '+919819901001' }),
      },
      bookingIntent: {
        findUnique: jest.fn(async ({ where }: any) => {
          if (where.idempotencyKey) {
            return Array.from(bookingIntents.values()).find((b) => b.idempotencyKey === where.idempotencyKey) ?? null;
          }
          return bookingIntents.get(where.id) ?? null;
        }),
        create: jest.fn(async ({ data }: any) => {
          const rec = {
            id: `book-${bookingIntents.size + 1}`,
            portalUser: { id: 'pu-1', mobileE164: '+919819901001' },
            ...data,
          };
          bookingIntents.set(rec.id, rec);
          return rec;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const existing = bookingIntents.get(where.id);
          const updated = { ...existing, ...data };
          bookingIntents.set(where.id, updated);
          return updated;
        }),
      },
      consentRecord: { create: jest.fn().mockResolvedValue({}) },
      websiteAuditLog: { create: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    } as unknown as PrismaService;

    service = new BookingsService(
      prisma,
      redis,
      new CaptchaService(config),
      config,
      notifications,
      providers,
      publicService,
      mockHms,
    );
  });

  afterEach(() => {
    delete process.env.SKIP_DB_CONNECT;
  });

  it('prevents concurrent slot lock races and enforces owner token on release', async () => {
    const [r1, r2] = await Promise.allSettled([
      service.acquireSlotLock({
        doctorId: 'hms-doc-marcus-smith',
        branchId: 'mock-branch-main',
        date: '2026-12-10',
        startTime: '09:00',
        endTime: '09:15',
      }),
      service.acquireSlotLock({
        doctorId: 'hms-doc-marcus-smith',
        branchId: 'mock-branch-main',
        date: '2026-12-10',
        startTime: '09:00',
        endTime: '09:15',
      }),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === 'fulfilled');
    const rejected = [r1, r2].filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictException);

    const lock = (fulfilled[0] as PromiseFulfilledResult<any>).value;
    await expect(service.releaseSlotLock(lock.lockToken, 'wrong-owner')).rejects.toThrow(
      ForbiddenException,
    );

    await service.releaseSlotLock(lock.lockToken, lock.ownerToken);
    const reacquired = await service.acquireSlotLock({
      doctorId: 'hms-doc-marcus-smith',
      branchId: 'mock-branch-main',
      date: '2026-12-10',
      startTime: '09:00',
      endTime: '09:15',
    });
    expect(reacquired.lockToken).toBeDefined();
  });

  it('requires OTP before booking, supports idempotent replay/422, and cancels reminders on reschedule/cancel', async () => {
    const lock = await service.acquireSlotLock({
      doctorId: 'hms-doc-marcus-smith',
      branchId: 'mock-branch-main',
      date: '2026-12-10',
      startTime: '09:30',
      endTime: '09:45',
    });

    // Unverified OTP token rejected before HMS call
    await expect(
      service.createBooking(
        {
          lockToken: lock.lockToken,
          ownerToken: lock.ownerToken,
          bookingOtpToken: 'bad.token',
          departmentId: 'hms-dept-card',
          doctorId: 'hms-doc-marcus-smith',
          branchId: 'mock-branch-main',
          appointmentDate: '2026-12-10',
          startTime: '09:30',
          endTime: '09:45',
          mobile: '+919819901001',
          firstName: 'John',
          lastName: 'Doe',
          reason: 'Chest checkup',
          payAtBooking: false,
          dpdpConsent: true,
        },
        'idem-book-1',
        { ipAddress: '127.0.0.1', userAgent: 'jest' },
      ),
    ).rejects.toThrow(UnauthorizedException);

    await service.requestBookingOtp(
      { mobile: '+919819901001', captchaToken: 'dev-captcha-pass' },
      '127.0.0.1',
    );
    const otpRes = await service.verifyBookingOtp({ mobile: '+919819901001', otp: '123456' });

    const bookingPayload = {
      lockToken: lock.lockToken,
      ownerToken: lock.ownerToken,
      bookingOtpToken: otpRes.bookingOtpToken,
      departmentId: 'hms-dept-card',
      doctorId: 'hms-doc-marcus-smith',
      branchId: 'mock-branch-main',
      appointmentDate: '2026-12-10',
      startTime: '09:30',
      endTime: '09:45',
      mobile: '+919819901001',
      firstName: 'John',
      lastName: 'Doe',
      reason: 'Chest checkup',
      payAtBooking: false,
      dpdpConsent: true as const,
    };

    const created = await service.createBooking(bookingPayload, 'idem-book-1', {
      ipAddress: '127.0.0.1',
      userAgent: 'jest',
    });
    expect(created.status).toBe('CONFIRMED');
    expect(notifications.scheduleReminders).toHaveBeenCalledTimes(1);

    // Idempotent replay
    const replayed = await service.createBooking(bookingPayload, 'idem-book-1', {
      ipAddress: '127.0.0.1',
      userAgent: 'jest',
    });
    expect(replayed.bookingId).toBe(created.bookingId);

    // Same key + different slot -> 422
    await expect(
      service.createBooking({ ...bookingPayload, startTime: '10:00' }, 'idem-book-1', {
        ipAddress: '127.0.0.1',
        userAgent: 'jest',
      }),
    ).rejects.toThrow(UnprocessableEntityException);

    // Reschedule cancels old reminders & schedules new ones
    const lock2 = await service.acquireSlotLock({
      doctorId: 'hms-doc-marcus-smith',
      branchId: 'mock-branch-main',
      date: '2026-12-10',
      startTime: '10:00',
      endTime: '10:15',
    });
    const rescheduled = await service.rescheduleBooking(
      created.bookingId,
      {
        lockToken: lock2.lockToken,
        ownerToken: lock2.ownerToken,
        bookingOtpToken: created.manageToken!,
        appointmentDate: '2026-12-10',
        startTime: '10:00',
        endTime: '10:15',
        reason: 'Later slot',
      },
      'idem-resched-1',
      { ipAddress: '127.0.0.1', userAgent: 'jest' },
    );
    expect(rescheduled.startTime).toBe('10:00');
    expect(notifications.cancelReminders).toHaveBeenCalledWith(created.bookingId);
    expect(notifications.scheduleReminders).toHaveBeenCalledTimes(2);

    // Cancel removes reminders
    const cancelled = await service.cancelBooking(
      created.bookingId,
      { bookingOtpToken: rescheduled.manageToken!, reason: 'Plans changed' },
      { ipAddress: '127.0.0.1', userAgent: 'jest' },
    );
    expect(cancelled.status).toBe('CANCELLED');
    expect(notifications.cancelReminders).toHaveBeenCalledTimes(2);
  });

  it('rejects expired SlotLock with ConflictException', async () => {
    const lock = await service.acquireSlotLock({
      doctorId: 'hms-doc-marcus-smith',
      branchId: 'mock-branch-main',
      date: '2026-12-10',
      startTime: '10:30',
      endTime: '10:45',
    });
    // Force expiry in mock store
    const stored = await prisma.slotLock.findUnique({ where: { lockToken: lock.lockToken } });
    stored.expiresAt = new Date(Date.now() - 1000);
    stored.status = SlotLockStatus.LOCKED;

    await service.requestBookingOtp(
      { mobile: '+919819901001', captchaToken: 'dev-captcha-pass' },
      '127.0.0.1',
    );
    const otpRes = await service.verifyBookingOtp({ mobile: '+919819901001', otp: '123456' });

    await expect(
      service.createBooking(
        {
          lockToken: lock.lockToken,
          ownerToken: lock.ownerToken,
          bookingOtpToken: otpRes.bookingOtpToken,
          departmentId: 'hms-dept-card',
          doctorId: 'hms-doc-marcus-smith',
          branchId: 'mock-branch-main',
          appointmentDate: '2026-12-10',
          startTime: '10:30',
          endTime: '10:45',
          mobile: '+919819901001',
          firstName: 'John',
          lastName: 'Doe',
          reason: 'Checkup',
          payAtBooking: false,
          dpdpConsent: true,
        },
        'idem-expired-1',
        { ipAddress: '127.0.0.1', userAgent: 'jest' },
      ),
    ).rejects.toThrow(ConflictException);
  });
});
