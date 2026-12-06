import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BookingIntentStatus,
  DpdpPurpose,
  OtpPurpose,
  SlotLockStatus,
} from '@prisma/client';
import {
  BookingOtpRequestInput,
  BookingOtpVerifyInput,
  CancelBookingInput,
  CreateBookingInput,
  CreateSlotLockInput,
  RescheduleBookingInput,
  maskMobile,
} from '@hospital-website/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';
import { CaptchaService } from '../../common/captcha/captcha.service';
import { HMS_ADAPTER_TOKEN, HmsAdapter } from '../hms-adapter/hms-adapter.interface';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationProvidersService } from '../notifications/notification-providers';
import { PublicService } from '../public/public.service';

const SLOT_LOCK_TTL_SECONDS = 300; // 5 minutes
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_LOCKOUT_MS = 15 * 60 * 1000;
const OTP_TOKEN_TTL_SECONDS = 900; // 15 minutes

interface BookingOtpTokenPayload {
  jti: string;
  mobile: string;
  scope: 'booking' | 'manage';
  bookingId?: string;
  exp: number;
}

@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly captchaService: CaptchaService,
    private readonly configService: ConfigService,
    private readonly notifications: NotificationsService,
    private readonly notificationProviders: NotificationProvidersService,
    private readonly publicService: PublicService,
    @Inject(HMS_ADAPTER_TOKEN) private readonly hmsAdapter: HmsAdapter,
  ) {}

  private get otpSecret(): string {
    return this.configService.get<string>('OTP_HASH_SECRET', 'dev-otp-hmac-secret-change-in-prod');
  }

  private hashOtp(mobile: string, otp: string): string {
    return crypto
      .createHmac('sha256', this.otpSecret)
      .update(`${mobile}:${otp}`)
      .digest('hex');
  }

  private computeBookingHash(input: CreateBookingInput): string {
    return crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          doctorId: input.doctorId,
          departmentId: input.departmentId,
          appointmentDate: input.appointmentDate,
          startTime: input.startTime,
          endTime: input.endTime,
          mobile: input.mobile,
          reason: input.reason,
        }),
      )
      .digest('hex');
  }

  signOtpToken(
    mobileE164: string,
    scope: 'booking' | 'manage' = 'booking',
    bookingId?: string,
  ): string {
    const payload: BookingOtpTokenPayload = {
      jti: crypto.randomUUID(),
      mobile: mobileE164,
      scope,
      ...(bookingId ? { bookingId } : {}),
      exp: Math.floor(Date.now() / 1000) + OTP_TOKEN_TTL_SECONDS,
    };
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.otpSecret)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  verifyOtpToken(token: string): BookingOtpTokenPayload {
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new UnauthorizedException('Invalid booking OTP verification token');
    }
    const [encoded, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.otpSecret)
      .update(encoded)
      .digest('base64url');

    if (
      sig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))
    ) {
      throw new UnauthorizedException('Invalid booking OTP verification signature');
    }

    const decoded = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as BookingOtpTokenPayload;
    if (!decoded.mobile || !decoded.jti || decoded.exp < Math.floor(Date.now() / 1000)) {
      throw new UnauthorizedException('Booking OTP verification expired; please re-verify mobile');
    }
    return decoded;
  }

  /**
   * Verifies a booking OTP token is bound to expectedMobile and consumes its single-use jti.
   */
  async consumeBookingOtpToken(
    token: string,
    expectedMobile: string,
  ): Promise<BookingOtpTokenPayload> {
    const payload = this.verifyOtpToken(token);
    if (payload.scope !== 'booking') {
      throw new ForbiddenException('Invalid token scope for booking confirmation');
    }
    if (payload.mobile !== expectedMobile) {
      throw new ForbiddenException('Verified OTP mobile does not match booking mobile');
    }
    const ttlRemaining = Math.max(1, payload.exp - Math.floor(Date.now() / 1000));
    const freshUse = await this.redis.acquireLock(
      `otp_token:consumed:${payload.jti}`,
      expectedMobile,
      ttlRemaining,
    );
    if (!freshUse) {
      throw new UnauthorizedException('Booking OTP verification token is single-use and already consumed');
    }
    return payload;
  }

  private slotRedisKey(doctorId: string, date: string, startTime: string): string {
    return `slot_lock:${doctorId}:${date}:${startTime}`;
  }

  private async resolveDoctorContext(doctorIdentifier: string, branchId?: string): Promise<{
    doctorId: string;
    departmentId: string;
    branchId: string;
  }> {
    const hmsDoctors = await this.hmsAdapter.getDoctors();
    const direct = hmsDoctors.find((d) => d.id === doctorIdentifier);
    if (direct) {
      return {
        doctorId: direct.id,
        departmentId: direct.departmentId,
        branchId: branchId || 'default-branch',
      };
    }

    // Resolve via CMS/catalog slug or hmsDoctorId -> match to live HMS doctor by lastName/specialization
    const catalogDoctors = (await this.publicService.getDoctors({ locale: 'en', limit: 50 })).items;
    const catDoc = catalogDoctors.find(
      (d) => d.slug === doctorIdentifier || d.hmsDoctorId === doctorIdentifier || d.id === doctorIdentifier,
    );

    if (catDoc) {
      const lastName = catDoc.fullName.split(/\s+/).slice(-1)[0]?.toLowerCase() ?? '';
      const matched = hmsDoctors.find(
        (d) =>
          d.id === catDoc.hmsDoctorId ||
          (lastName && d.lastName.toLowerCase() === lastName),
      );
      if (matched) {
        return {
          doctorId: matched.id,
          departmentId: matched.departmentId,
          branchId: branchId || 'default-branch',
        };
      }
    }

    throw new NotFoundException(`Doctor '${doctorIdentifier}' not found in HMS directory`);
  }

  async getDoctorSlots(doctorIdentifier: string, date: string, branchId?: string) {
    const resolved = await this.resolveDoctorContext(doctorIdentifier, branchId);
    const hmsSlots = await this.hmsAdapter.getSlots(resolved.doctorId, date, branchId);

    const activeRedisKeys = await this.redis.listKeysByPrefix(
      `slot_lock:${resolved.doctorId}:${date}:`,
    );
    const lockedStartTimes = new Set(
      activeRedisKeys.map((k) => k.split(':').slice(-1)[0]).filter(Boolean),
    );

    const now = new Date();
    const dbLocks = await this.prisma.slotLock.findMany({
      where: {
        hmsDoctorId: resolved.doctorId,
        slotDate: new Date(`${date}T00:00:00.000Z`),
        status: SlotLockStatus.LOCKED,
        expiresAt: { gt: now },
      },
      select: { startTime: true },
    });
    for (const l of dbLocks) {
      lockedStartTimes.add(l.startTime);
    }

    return {
      doctorId: resolved.doctorId,
      departmentId: resolved.departmentId,
      branchId: hmsSlots.slots[0]?.branchId || resolved.branchId,
      date: hmsSlots.date,
      onLeave: hmsSlots.onLeave,
      leaveReason: hmsSlots.leaveReason,
      slots: hmsSlots.slots.map((s) => {
        const isLocked = lockedStartTimes.has(s.startTime);
        return {
          ...s,
          locked: isLocked,
          available: s.available && !isLocked,
        };
      }),
    };
  }

  async acquireSlotLock(dto: CreateSlotLockInput) {
    const resolved = await this.resolveDoctorContext(dto.doctorId, dto.branchId);
    const daySlots = await this.hmsAdapter.getSlots(resolved.doctorId, dto.date, dto.branchId);

    if (daySlots.onLeave) {
      throw new ConflictException(daySlots.leaveReason || 'Doctor is on leave on selected date');
    }

    const target = daySlots.slots.find(
      (s) => s.startTime === dto.startTime && s.endTime === dto.endTime,
    );
    if (!target || !target.available) {
      throw new ConflictException(`Slot ${dto.startTime} on ${dto.date} is unavailable`);
    }

    const effectiveBranchId = target.branchId || dto.branchId;
    const ownerToken = crypto.randomUUID();
    const lockToken = crypto.randomUUID();
    const lockKey = this.slotRedisKey(resolved.doctorId, dto.date, dto.startTime);

    const acquired = await this.redis.acquireLock(lockKey, ownerToken, SLOT_LOCK_TTL_SECONDS);
    if (!acquired) {
      throw new ConflictException(
        `Slot ${dto.startTime} on ${dto.date} is temporarily held by another patient`,
      );
    }

    const expiresAt = new Date(Date.now() + SLOT_LOCK_TTL_SECONDS * 1000);
    await this.prisma.slotLock.create({
      data: {
        lockToken,
        hmsDoctorId: resolved.doctorId,
        hmsBranchId: effectiveBranchId,
        slotDate: new Date(`${dto.date}T00:00:00.000Z`),
        startTime: dto.startTime,
        endTime: dto.endTime,
        holderKey: ownerToken,
        status: SlotLockStatus.LOCKED,
        expiresAt,
      },
    });

    return {
      lockToken,
      ownerToken,
      doctorId: resolved.doctorId,
      departmentId: resolved.departmentId,
      branchId: effectiveBranchId,
      expiresAt: expiresAt.toISOString(),
      ttlSeconds: SLOT_LOCK_TTL_SECONDS,
    };
  }

  async releaseSlotLock(lockToken: string, ownerToken: string): Promise<void> {
    const lock = await this.prisma.slotLock.findUnique({ where: { lockToken } });
    if (!lock) return;
    if (lock.holderKey !== ownerToken) {
      throw new ForbiddenException('Invalid slot lock owner token');
    }

    const dateStr = lock.slotDate.toISOString().slice(0, 10);
    const lockKey = this.slotRedisKey(lock.hmsDoctorId, dateStr, lock.startTime);
    await this.redis.releaseLock(lockKey, ownerToken);

    if (lock.status === SlotLockStatus.LOCKED) {
      await this.prisma.slotLock.update({
        where: { id: lock.id },
        data: { status: SlotLockStatus.RELEASED },
      });
    }
  }

  async requestBookingOtp(dto: BookingOtpRequestInput, ipAddress: string) {
    const nodeEnv = this.configService.get<string>('NODE_ENV', process.env.NODE_ENV || 'development');
    const sandboxFlag = this.configService.get<string>('OTP_SANDBOX_MODE', '');
    if (nodeEnv === 'production' && sandboxFlag === 'true') {
      throw new ServiceUnavailableException('OTP sandbox mode is strictly disabled in production');
    }

    const perMobileCount = await this.redis.incrementWithTtl(`otp_rate:mobile:${dto.mobile}`, 60);
    if (perMobileCount > 5) {
      throw new HttpException(
        'Too many OTP requests for this mobile number. Try again shortly.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const perIpCount = await this.redis.incrementWithTtl(`otp_rate:ip:${ipAddress}`, 60);
    if (perIpCount > 10) {
      throw new HttpException(
        'Too many OTP requests from this IP address. Try again shortly.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    await this.captchaService.verify(dto.captchaToken, ipAddress);

    const now = new Date();
    const recentLock = await this.prisma.otpChallenge.findFirst({
      where: {
        mobileE164: dto.mobile,
        purpose: OtpPurpose.BOOKING_VERIFY,
        lockedUntil: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (recentLock) {
      throw new ForbiddenException('Too many failed OTP attempts; please retry later');
    }

    const sandboxMode =
      nodeEnv !== 'production' &&
      this.configService.get<string>('OTP_SANDBOX_MODE', 'true') === 'true';
    const otpCode = sandboxMode
      ? '123456'
      : String(crypto.randomInt(100000, 999999));

    await this.prisma.otpChallenge.create({
      data: {
        mobileE164: dto.mobile,
        otpHash: this.hashOtp(dto.mobile, otpCode),
        purpose: OtpPurpose.BOOKING_VERIFY,
        expiresAt: new Date(now.getTime() + OTP_TTL_MS),
      },
    });

    await this.notificationProviders.sendSmsMsg91({
      mobileE164: dto.mobile,
      templateKey: 'BOOKING_OTP',
      variables: { otp: otpCode },
    });

    // Intentionally identical response regardless of whether HMS patient exists
    return {
      sent: true,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      ...(sandboxMode ? { sandboxHint: '123456' } : {}),
    };
  }

  async verifyBookingOtp(dto: BookingOtpVerifyInput) {
    const now = new Date();
    const challenge = await this.prisma.otpChallenge.findFirst({
      where: {
        mobileE164: dto.mobile,
        purpose: OtpPurpose.BOOKING_VERIFY,
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!challenge || challenge.expiresAt <= now) {
      throw new UnauthorizedException('OTP expired or not requested');
    }
    if (challenge.lockedUntil && challenge.lockedUntil > now) {
      throw new ForbiddenException('OTP verification temporarily locked');
    }

    const expectedHash = this.hashOtp(dto.mobile, dto.otp);
    if (expectedHash !== challenge.otpHash) {
      const nextAttempts = challenge.attempts + 1;
      await this.prisma.otpChallenge.update({
        where: { id: challenge.id },
        data: {
          attempts: nextAttempts,
          ...(nextAttempts >= 5 ? { lockedUntil: new Date(now.getTime() + OTP_LOCKOUT_MS) } : {}),
        },
      });
      throw new UnauthorizedException('Invalid OTP code');
    }

    await this.prisma.otpChallenge.update({
      where: { id: challenge.id },
      data: { consumedAt: now },
    });

    return {
      verified: true,
      bookingOtpToken: this.signOtpToken(dto.mobile),
      expiresInSeconds: OTP_TOKEN_TTL_SECONDS,
    };
  }

  async createBooking(
    dto: CreateBookingInput,
    idempotencyKey: string | undefined,
    meta: { ipAddress: string; userAgent: string },
  ) {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException('Idempotency-Key header is required');
    }

    const cleanKey = idempotencyKey.trim();
    const existingIntent = await this.prisma.bookingIntent.findUnique({
      where: { idempotencyKey: cleanKey },
      include: { slotLock: true },
    });

    if (existingIntent) {
      const payloadMatches =
        existingIntent.hmsDoctorId === dto.doctorId &&
        existingIntent.appointmentDate.toISOString().slice(0, 10) === dto.appointmentDate &&
        existingIntent.startTime === dto.startTime;

      if (!payloadMatches) {
        throw new UnprocessableEntityException(
          'Idempotency-Key already used with different booking parameters',
        );
      }
      return this.formatBookingResponse(existingIntent);
    }

    // 1. Enforce OTP verification (mobile-bound + single-use) BEFORE any HMS patient lookup or booking
    await this.consumeBookingOtpToken(dto.bookingOtpToken, dto.mobile);

    // 2. Validate SlotLock ownership & expiry
    const lock = await this.prisma.slotLock.findUnique({
      where: { lockToken: dto.lockToken },
    });
    if (!lock || lock.status !== SlotLockStatus.LOCKED) {
      throw new ConflictException('Slot reservation not found or already used');
    }
    if (lock.holderKey !== dto.ownerToken) {
      throw new ForbiddenException('Invalid slot lock owner token');
    }
    if (lock.expiresAt <= new Date()) {
      await this.prisma.slotLock.update({
        where: { id: lock.id },
        data: { status: SlotLockStatus.EXPIRED },
      });
      throw new ConflictException('Slot reservation expired; please pick another slot');
    }

    const resolved = await this.resolveDoctorContext(dto.doctorId, lock.hmsBranchId);
    const branchId = lock.hmsBranchId;

    // 3. Upsert PortalUser for ownership of future reschedule/cancel
    const portalUser = await this.prisma.portalUser.upsert({
      where: { mobileE164: dto.mobile },
      update: { lastLoginAt: new Date() },
      create: { mobileE164: dto.mobile },
    });

    // 4. Match existing vs new patient AFTER OTP verification with uniform timing floor
    const matchStartedMs = Date.now();
    const patientMatch = await this.hmsAdapter.createOrMatchPatient(
      {
        mobileE164: dto.mobile,
        uhid: dto.uhid,
        firstName: dto.firstName,
        lastName: dto.lastName,
        dateOfBirth: dto.dateOfBirth,
        gender: dto.gender,
        branchId,
      },
      `pat-${cleanKey}`,
    );

    let hmsAppointmentId: string | null = null;
    let hmsAppointmentNumber: string | null = null;
    let bookingStatus: BookingIntentStatus = BookingIntentStatus.CONFIRMED;
    let hmsPatientId = patientMatch.patient?.id ?? `pending-${crypto.randomUUID().slice(0, 8)}`;

    if (patientMatch.patient) {
      const hmsApt = await this.hmsAdapter.bookAppointment(
        {
          patientId: patientMatch.patient.id,
          doctorId: resolved.doctorId,
          departmentId: resolved.departmentId,
          branchId,
          appointmentDate: dto.appointmentDate,
          startTime: dto.startTime,
          endTime: dto.endTime,
          reason: dto.reason,
        },
        cleanKey,
      );
      hmsAppointmentId = hmsApt.id;
      hmsAppointmentNumber = hmsApt.appointmentNumber;
      hmsPatientId = patientMatch.patient.id;
    } else {
      bookingStatus = BookingIntentStatus.SYNC_QUEUED;
      hmsAppointmentNumber = `WEB-${Date.now().toString(36).toUpperCase()}`;
    }

    const elapsedMs = Date.now() - matchStartedMs;
    if (elapsedMs < 15) {
      await new Promise((resolve) => setTimeout(resolve, 15 - elapsedMs));
    }

    const policyVersion = this.configService.get<string>('DPDP_CONSENT_POLICY_VERSION', '2026.1');
    const subjectHash = crypto.createHash('sha256').update(dto.mobile).digest('hex');

    const created = await this.prisma.$transaction(async (tx) => {
      await tx.slotLock.update({
        where: { id: lock.id },
        data: { status: SlotLockStatus.CONSUMED },
      });

      const intent = await tx.bookingIntent.create({
        data: {
          idempotencyKey: cleanKey,
          portalUserId: portalUser.id,
          slotLockId: lock.id,
          hmsPatientId,
          hmsDoctorId: resolved.doctorId,
          hmsDepartmentId: resolved.departmentId,
          hmsBranchId: branchId,
          appointmentDate: new Date(`${dto.appointmentDate}T00:00:00.000Z`),
          startTime: dto.startTime,
          endTime: dto.endTime,
          payAtBooking: dto.payAtBooking,
          hmsAppointmentId,
          hmsAppointmentNumber,
          status: bookingStatus,
        },
      });

      await tx.consentRecord.create({
        data: {
          portalUserId: portalUser.id,
          subjectHash,
          purpose: DpdpPurpose.APPOINTMENT_BOOKING,
          policyVersion,
          granted: true,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      await tx.websiteAuditLog.create({
        data: {
          actorId: portalUser.id,
          actorType: 'PATIENT',
          action: 'BOOKING_CREATE',
          resourceType: 'BookingIntent',
          resourceId: intent.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            appointmentNumber: hmsAppointmentNumber,
            status: bookingStatus,
            mobileMasked: maskMobile(dto.mobile),
          },
        },
      });

      return intent;
    });

    // Release Redis lock cleanly (slot is now persisted in HMS/BookingIntent)
    await this.redis.releaseLock(
      this.slotRedisKey(resolved.doctorId, dto.appointmentDate, dto.startTime),
      dto.ownerToken,
    );

    // Enqueue BullMQ confirmation + 24h & 2h reminders
    await this.notifications.sendBookingEvent({
      bookingIntentId: created.id,
      templateKey: 'BOOKING_CONFIRMED',
      mobileE164: dto.mobile,
      appointmentNumber: hmsAppointmentNumber ?? created.id,
      appointmentDate: dto.appointmentDate,
      startTime: dto.startTime,
    });
    await this.notifications.scheduleReminders({
      bookingIntentId: created.id,
      mobileE164: dto.mobile,
      appointmentNumber: hmsAppointmentNumber ?? created.id,
      appointmentDate: dto.appointmentDate,
      startTime: dto.startTime,
    });

    // Never expose whether patient record existed in HMS prior to OTP
    const manageToken = this.signOtpToken(dto.mobile, 'manage', created.id);
    return this.formatBookingResponse(created, manageToken);
  }

  async rescheduleBooking(
    bookingId: string,
    dto: RescheduleBookingInput,
    idempotencyKey: string | undefined,
    meta: { ipAddress: string; userAgent: string },
  ) {
    const intent = await this.prisma.bookingIntent.findUnique({
      where: { id: bookingId },
      include: { portalUser: true },
    });
    if (!intent) throw new NotFoundException('Booking not found');
    if (intent.status === BookingIntentStatus.CANCELLED) {
      throw new ConflictException('Cancelled booking cannot be rescheduled');
    }

    const otpPayload = this.verifyOtpToken(dto.bookingOtpToken);
    if (!intent.portalUser || intent.portalUser.mobileE164 !== otpPayload.mobile) {
      throw new ForbiddenException('Not authorized to modify this booking');
    }
    if (otpPayload.scope === 'manage' && otpPayload.bookingId !== intent.id) {
      throw new ForbiddenException('Manage token is not valid for this booking');
    }
    if (otpPayload.scope === 'booking') {
      await this.consumeBookingOtpToken(dto.bookingOtpToken, intent.portalUser.mobileE164);
    }

    const newLock = await this.prisma.slotLock.findUnique({
      where: { lockToken: dto.lockToken },
    });
    if (!newLock || newLock.status !== SlotLockStatus.LOCKED || newLock.expiresAt <= new Date()) {
      throw new ConflictException('New slot reservation expired or invalid');
    }
    if (newLock.holderKey !== dto.ownerToken) {
      throw new ForbiddenException('Invalid slot lock owner token');
    }

    if (intent.hmsAppointmentId) {
      await this.hmsAdapter.rescheduleAppointment(
        intent.hmsAppointmentId,
        {
          appointmentDate: dto.appointmentDate,
          startTime: dto.startTime,
          endTime: dto.endTime,
          rescheduleReason: dto.reason,
        },
        idempotencyKey,
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.slotLock.update({
        where: { id: newLock.id },
        data: { status: SlotLockStatus.CONSUMED },
      });

      const nextIntent = await tx.bookingIntent.update({
        where: { id: intent.id },
        data: {
          appointmentDate: new Date(`${dto.appointmentDate}T00:00:00.000Z`),
          startTime: dto.startTime,
          endTime: dto.endTime,
          status: BookingIntentStatus.CONFIRMED,
        },
      });

      await tx.websiteAuditLog.create({
        data: {
          actorId: intent.portalUser!.id,
          actorType: 'PATIENT',
          action: 'BOOKING_RESCHEDULE',
          resourceType: 'BookingIntent',
          resourceId: intent.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            appointmentNumber: intent.hmsAppointmentNumber,
            newDate: dto.appointmentDate,
            newStartTime: dto.startTime,
          },
        },
      });

      return nextIntent;
    });

    await this.redis.releaseLock(
      this.slotRedisKey(intent.hmsDoctorId, dto.appointmentDate, dto.startTime),
      dto.ownerToken,
    );

    // Cancel old 24h & 2h reminder jobs and schedule fresh ones
    await this.notifications.cancelReminders(intent.id);
    await this.notifications.sendBookingEvent({
      bookingIntentId: intent.id,
      templateKey: 'BOOKING_RESCHEDULED',
      mobileE164: otpPayload.mobile,
      appointmentNumber: intent.hmsAppointmentNumber ?? intent.id,
      appointmentDate: dto.appointmentDate,
      startTime: dto.startTime,
    });
    await this.notifications.scheduleReminders({
      bookingIntentId: intent.id,
      mobileE164: otpPayload.mobile,
      appointmentNumber: intent.hmsAppointmentNumber ?? intent.id,
      appointmentDate: dto.appointmentDate,
      startTime: dto.startTime,
    });

    const manageToken = this.signOtpToken(otpPayload.mobile, 'manage', updated.id);
    return this.formatBookingResponse(updated, manageToken);
  }

  async cancelBooking(
    bookingId: string,
    dto: CancelBookingInput,
    meta: { ipAddress: string; userAgent: string },
  ) {
    const intent = await this.prisma.bookingIntent.findUnique({
      where: { id: bookingId },
      include: { portalUser: true },
    });
    if (!intent) throw new NotFoundException('Booking not found');
    if (intent.status === BookingIntentStatus.CANCELLED) {
      return this.formatBookingResponse(intent);
    }

    const otpPayload = this.verifyOtpToken(dto.bookingOtpToken);
    if (!intent.portalUser || intent.portalUser.mobileE164 !== otpPayload.mobile) {
      throw new ForbiddenException('Not authorized to cancel this booking');
    }
    if (otpPayload.scope === 'manage' && otpPayload.bookingId !== intent.id) {
      throw new ForbiddenException('Manage token is not valid for this booking');
    }
    if (otpPayload.scope === 'booking') {
      await this.consumeBookingOtpToken(dto.bookingOtpToken, intent.portalUser.mobileE164);
    }

    if (intent.hmsAppointmentId) {
      await this.hmsAdapter.cancelAppointment(intent.hmsAppointmentId, dto.reason);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const nextIntent = await tx.bookingIntent.update({
        where: { id: intent.id },
        data: { status: BookingIntentStatus.CANCELLED },
      });

      await tx.websiteAuditLog.create({
        data: {
          actorId: intent.portalUser!.id,
          actorType: 'PATIENT',
          action: 'BOOKING_CANCEL',
          resourceType: 'BookingIntent',
          resourceId: intent.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { appointmentNumber: intent.hmsAppointmentNumber },
        },
      });

      return nextIntent;
    });

    await this.notifications.cancelReminders(intent.id);
    await this.notifications.sendBookingEvent({
      bookingIntentId: intent.id,
      templateKey: 'BOOKING_CANCELLED',
      mobileE164: otpPayload.mobile,
      appointmentNumber: intent.hmsAppointmentNumber ?? intent.id,
      appointmentDate: intent.appointmentDate.toISOString().slice(0, 10),
      startTime: intent.startTime,
    });

    const manageToken = this.signOtpToken(otpPayload.mobile, 'manage', updated.id);
    return this.formatBookingResponse(updated, manageToken);
  }

  private formatBookingResponse(
    intent: {
      id: string;
      hmsAppointmentId: string | null;
      hmsAppointmentNumber: string | null;
      hmsDoctorId: string;
      hmsDepartmentId: string;
      hmsBranchId: string;
      appointmentDate: Date;
      startTime: string;
      endTime: string;
      status: BookingIntentStatus;
    },
    manageToken?: string,
  ) {
    return {
      bookingId: intent.id,
      hmsAppointmentId: intent.hmsAppointmentId,
      appointmentNumber: intent.hmsAppointmentNumber,
      doctorId: intent.hmsDoctorId,
      departmentId: intent.hmsDepartmentId,
      branchId: intent.hmsBranchId,
      appointmentDate: intent.appointmentDate.toISOString().slice(0, 10),
      startTime: intent.startTime,
      endTime: intent.endTime,
      status: intent.status,
      ...(manageToken ? { manageToken } : {}),
    };
  }
}
