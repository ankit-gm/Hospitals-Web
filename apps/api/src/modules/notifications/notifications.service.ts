import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BookingIntentStatus,
  NotificationChannel,
  NotificationDeliveryStatus,
} from '@prisma/client';
import { Queue, Worker, type Job } from 'bullmq';
import { maskMobile } from '@hospital-website/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationProvidersService } from './notification-providers';

export const NOTIFICATIONS_QUEUE = 'hospital-notifications';

export interface BookingNotificationJobData {
  bookingIntentId?: string;
  channel: 'SMS' | 'WHATSAPP' | 'EMAIL';
  templateKey:
    | 'BOOKING_CONFIRMED'
    | 'BOOKING_RESCHEDULED'
    | 'BOOKING_CANCELLED'
    | 'REMINDER_24H'
    | 'REMINDER_2H'
    | 'PAYMENT_RECEIPT'
    | 'PAYMENT_REFUND';
  mobileE164: string;
  email?: string;
  appointmentNumber: string;
  appointmentDate: string;
  startTime: string;
}

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private queue: Queue<BookingNotificationJobData> | null = null;
  private worker: Worker<BookingNotificationJobData> | null = null;
  private reconcileTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly providers: NotificationProvidersService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.SKIP_DB_CONNECT === 'true') {
      return;
    }

    const redisUrl = this.configService.get<string>('REDIS_URL', 'redis://127.0.0.1:6379');
    const parsed = new URL(redisUrl);
    const connection = {
      host: parsed.hostname,
      port: Number(parsed.port || 6379),
      ...(parsed.password ? { password: parsed.password } : {}),
    };

    try {
      this.queue = new Queue<BookingNotificationJobData>(NOTIFICATIONS_QUEUE, { connection });
      this.worker = new Worker<BookingNotificationJobData>(
        NOTIFICATIONS_QUEUE,
        async (job) => this.processJob(job),
        { connection },
      );
      this.worker.on('failed', (job, err) => {
        this.logger.warn(`Notification job ${job?.id} failed: ${err.message}`);
      });

      if (this.configService.get<string>('ENABLE_REMINDER_RECONCILER', 'true') !== 'false') {
        this.reconcileTimer = setInterval(() => {
          void this.reconcileMissingReminders().catch((err) => {
            this.logger.warn(`Reminder reconciliation error: ${(err as Error).message}`);
          });
        }, 15 * 60 * 1000);
        this.reconcileTimer.unref?.();
      }
    } catch (err) {
      this.logger.warn(`BullMQ unavailable at startup: ${(err as Error).message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.reconcileTimer) {
      clearInterval(this.reconcileTimer);
      this.reconcileTimer = null;
    }
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
  }

  async processJob(job: Job<BookingNotificationJobData>): Promise<void> {
    const data = job.data;
    let providerMessageId = `sandbox-${Date.now()}`;

    if (data.channel === 'SMS') {
      const res = await this.providers.sendSmsMsg91({
        mobileE164: data.mobileE164,
        templateKey: data.templateKey,
        variables: {
          appointmentNumber: data.appointmentNumber,
          date: data.appointmentDate,
          time: data.startTime,
        },
      });
      providerMessageId = res.providerMessageId;
    } else if (data.channel === 'WHATSAPP') {
      const res = await this.providers.sendWhatsApp({
        mobileE164: data.mobileE164,
        templateKey: data.templateKey,
        variables: {
          appointmentNumber: data.appointmentNumber,
          date: data.appointmentDate,
          time: data.startTime,
        },
      });
      providerMessageId = res.providerMessageId;
    } else if (data.channel === 'EMAIL' && data.email) {
      const res = await this.providers.sendEmailAwsSes({
        toEmail: data.email,
        templateKey: data.templateKey,
        subject: `Appointment Update (${data.appointmentNumber})`,
      });
      providerMessageId = res.providerMessageId;
    }

    if (process.env.SKIP_DB_CONNECT !== 'true') {
      await this.prisma.notificationLog.create({
        data: {
          bookingIntentId: data.bookingIntentId || null,
          channel: data.channel as NotificationChannel,
          templateKey: data.templateKey,
          recipientMasked: maskMobile(data.mobileE164),
          status: NotificationDeliveryStatus.SENT,
          providerMessageId,
        },
      });
    }
  }

  async sendBookingEvent(params: {
    bookingIntentId?: string;
    templateKey:
      | 'BOOKING_CONFIRMED'
      | 'BOOKING_RESCHEDULED'
      | 'BOOKING_CANCELLED'
      | 'PAYMENT_RECEIPT'
      | 'PAYMENT_REFUND';
    mobileE164: string;
    email?: string;
    appointmentNumber: string;
    appointmentDate: string;
    startTime: string;
  }): Promise<void> {
    const jobs: BookingNotificationJobData[] = [
      { ...params, channel: 'SMS' },
      { ...params, channel: 'WHATSAPP' },
      ...(params.email ? [{ ...params, channel: 'EMAIL' as const }] : []),
    ];

    for (const payload of jobs) {
      if (this.queue) {
        await this.queue.add(payload.templateKey, payload, {
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: 50,
        });
      } else {
        await this.processJob({ data: payload } as Job<BookingNotificationJobData>);
      }
    }
  }

  async scheduleReminders(params: {
    bookingIntentId: string;
    mobileE164: string;
    appointmentNumber: string;
    appointmentDate: string;
    startTime: string;
  }): Promise<{ scheduledJobIds: string[] }> {
    // Interpret appointment time in IST (+05:30)
    const aptIso = `${params.appointmentDate}T${params.startTime}:00+05:30`;
    const aptTimeMs = new Date(aptIso).getTime();
    const now = Date.now();
    const scheduledJobIds: string[] = [];

    const offsets = [
      { key: 'REMINDER_24H' as const, suffix: '24h', offsetMs: 24 * 60 * 60 * 1000 },
      { key: 'REMINDER_2H' as const, suffix: '2h', offsetMs: 2 * 60 * 60 * 1000 },
    ];

    for (const item of offsets) {
      const delay = aptTimeMs - item.offsetMs - now;
      if (delay <= 0) continue;

      const jobId = `reminder-${item.suffix}-${params.bookingIntentId}`;
      const payload: BookingNotificationJobData = {
        bookingIntentId: params.bookingIntentId,
        channel: 'SMS',
        templateKey: item.key,
        mobileE164: params.mobileE164,
        appointmentNumber: params.appointmentNumber,
        appointmentDate: params.appointmentDate,
        startTime: params.startTime,
      };

      if (this.queue) {
        await this.queue.add(item.key, payload, {
          jobId,
          delay,
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: 50,
        });
      }
      scheduledJobIds.push(jobId);
    }

    return { scheduledJobIds };
  }

  async cancelReminders(bookingIntentId: string): Promise<string[]> {
    const cancelledIds: string[] = [];
    const jobIds = [
      `reminder-24h-${bookingIntentId}`,
      `reminder-2h-${bookingIntentId}`,
    ];

    for (const jobId of jobIds) {
      if (this.queue) {
        const existing = await this.queue.getJob(jobId);
        if (existing) {
          await existing.remove();
          cancelledIds.push(jobId);
        }
      }
    }
    return cancelledIds;
  }

  /**
   * Reconciliation job: rebuilds missing 24h and 2h delayed reminder jobs for upcoming
   * active bookings (e.g. after a Redis/BullMQ outage or failover).
   */
  async reconcileMissingReminders(now = new Date()): Promise<{
    scanned: number;
    rebuiltJobIds: string[];
  }> {
    const todayIso = now.toISOString().slice(0, 10);
    const upcomingBookings = await this.prisma.bookingIntent.findMany({
      where: {
        status: { in: [BookingIntentStatus.CONFIRMED, BookingIntentStatus.SYNC_QUEUED] },
        appointmentDate: { gte: new Date(`${todayIso}T00:00:00.000Z`) },
      },
      include: {
        portalUser: { select: { mobileE164: true } },
        notifications: {
          where: {
            templateKey: { in: ['REMINDER_24H', 'REMINDER_2H'] },
            status: NotificationDeliveryStatus.SENT,
          },
          select: { templateKey: true },
        },
      },
    });

    const rebuiltJobIds: string[] = [];

    for (const intent of upcomingBookings) {
      const mobileE164 = intent.portalUser?.mobileE164;
      if (!mobileE164) continue;

      const aptDateStr = intent.appointmentDate.toISOString().slice(0, 10);
      const aptTimeMs = new Date(`${aptDateStr}T${intent.startTime}:00+05:30`).getTime();
      const sentTemplates = new Set(intent.notifications.map((n) => n.templateKey));

      const specs = [
        { key: 'REMINDER_24H' as const, suffix: '24h', offsetMs: 24 * 60 * 60 * 1000 },
        { key: 'REMINDER_2H' as const, suffix: '2h', offsetMs: 2 * 60 * 60 * 1000 },
      ];

      for (const spec of specs) {
        if (sentTemplates.has(spec.key)) continue;
        const delay = aptTimeMs - spec.offsetMs - now.getTime();
        if (delay <= 0) continue;

        const jobId = `reminder-${spec.suffix}-${intent.id}`;
        const existingJob = this.queue ? await this.queue.getJob(jobId) : null;
        if (existingJob) continue;

        const payload: BookingNotificationJobData = {
          bookingIntentId: intent.id,
          channel: 'SMS',
          templateKey: spec.key,
          mobileE164,
          appointmentNumber: intent.hmsAppointmentNumber ?? intent.id,
          appointmentDate: aptDateStr,
          startTime: intent.startTime,
        };

        if (this.queue) {
          await this.queue.add(spec.key, payload, {
            jobId,
            delay,
            attempts: 3,
            backoff: { type: 'exponential', delay: 1000 },
            removeOnComplete: 50,
          });
        }
        rebuiltJobIds.push(jobId);
      }
    }

    return {
      scanned: upcomingBookings.length,
      rebuiltJobIds,
    };
  }
}
