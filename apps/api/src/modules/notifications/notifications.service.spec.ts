import { ConfigService } from '@nestjs/config';
import { BookingIntentStatus, NotificationDeliveryStatus } from '@prisma/client';
import { NotificationProvidersService } from './notification-providers';
import { NotificationsService } from './notifications.service';

describe('NotificationsService (Reminder Reconciliation)', () => {
  it('rebuilds missing 24h and 2h delayed reminder jobs for upcoming bookings', async () => {
    const config = {
      get: jest.fn((_k: string, def?: string) => def),
    } as unknown as ConfigService;

    const futureDate = new Date(Date.now() + 3 * 86_400_000);
    const bookingIntent = {
      id: 'intent-recon-1',
      hmsAppointmentNumber: 'APT-2026-9999',
      appointmentDate: new Date(`${futureDate.toISOString().slice(0, 10)}T00:00:00.000Z`),
      startTime: '11:00',
      status: BookingIntentStatus.CONFIRMED,
      portalUser: { mobileE164: '+919819901001' },
      // Simulate 24h already sent, but 2h missing from Redis queue
      notifications: [
        { templateKey: 'REMINDER_24H', status: NotificationDeliveryStatus.SENT },
      ],
    };

    const prisma = {
      bookingIntent: {
        findMany: jest.fn().mockResolvedValue([bookingIntent]),
      },
    } as any;

    const providers = {} as NotificationProvidersService;
    const service = new NotificationsService(config, prisma, providers);

    const addedJobs: Array<{ name: string; opts: any }> = [];
    (service as any).queue = {
      getJob: jest.fn().mockResolvedValue(null),
      add: jest.fn(async (name: string, _data: any, opts: any) => {
        addedJobs.push({ name, opts });
      }),
    };

    const result = await service.reconcileMissingReminders();
    expect(result.scanned).toBe(1);
    expect(result.rebuiltJobIds).toEqual(['reminder-2h-intent-recon-1']);
    expect(addedJobs).toHaveLength(1);
    expect(addedJobs[0]!.name).toBe('REMINDER_2H');
    expect(addedJobs[0]!.opts.jobId).toBe('reminder-2h-intent-recon-1');
  });
});
