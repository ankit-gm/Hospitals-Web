import { ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HmsAdapter } from '../hms-adapter/hms-adapter.interface';
import { TeleconsultService } from './teleconsult.service';

describe('TeleconsultService (Daily.co Window & Role-Scoped Tokens)', () => {
  const makeService = (nodeEnv = 'test') => {
    const config = {
      get: jest.fn((key: string, fallback?: string) => {
        if (key === 'NODE_ENV') return nodeEnv;
        if (key === 'DAILY_API_KEY') return '';
        if (key === 'JWT_ACCESS_SECRET') return 'teleconsult-test-secret';
        return fallback;
      }),
    } as unknown as ConfigService;

    const prisma = { websiteAuditLog: { create: jest.fn().mockResolvedValue({}) } } as any;
    const hmsAdapter = {
      getAppointmentsByPatient: jest.fn().mockResolvedValue([
        {
          id: 'apt-1',
          appointmentNumber: 'APT-1',
          patientId: 'pat-1',
          doctorId: 'doc-assigned',
          departmentId: 'dept-card',
          branchId: 'branch-1',
          appointmentDate: '2026-12-10',
          startTime: '10:00',
          endTime: '10:15',
          status: 'CONFIRMED',
        },
      ]),
    } as unknown as HmsAdapter;

    return new TeleconsultService(config, prisma, hmsAdapter);
  };

  it('issues scoped tokens for booked patient and assigned doctor strictly inside appointment window', async () => {
    const service = makeService();
    const insideWindow = new Date('2026-12-10T10:05:00+05:30');

    const patSession = await service.joinAsPatient({
      portalUserId: 'pu-1',
      patientId: 'pat-1',
      appointmentId: 'apt-1',
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
      now: insideWindow,
    });
    expect(patSession.role).toBe('patient');
    expect(patSession.roomUrl).toContain('consult-apt-1');

    const docSession = await service.issueDoctorToken({
      patientId: 'pat-1',
      appointmentId: 'apt-1',
      doctorId: 'doc-assigned',
      now: insideWindow,
    });
    expect(docSession.role).toBe('doctor');
    expect(docSession.roomName).toBe(patSession.roomName);

    // Unassigned doctor cannot obtain token
    await expect(
      service.issueDoctorToken({
        patientId: 'pat-1',
        appointmentId: 'apt-1',
        doctorId: 'doc-other',
        now: insideWindow,
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects teleconsultation outside the appointment window', async () => {
    const service = makeService();
    const tooEarly = new Date('2026-12-10T09:00:00+05:30');

    await expect(
      service.joinAsPatient({
        portalUserId: 'pu-1',
        patientId: 'pat-1',
        appointmentId: 'apt-1',
        meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
        now: tooEarly,
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('refuses sandbox Daily.co mode in NODE_ENV=production when DAILY_API_KEY is missing', async () => {
    const service = makeService('production');
    const insideWindow = new Date('2026-12-10T10:05:00+05:30');

    await expect(
      service.joinAsPatient({
        portalUserId: 'pu-1',
        patientId: 'pat-1',
        appointmentId: 'apt-1',
        meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
        now: insideWindow,
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('rejects IDOR attempt for appointmentId belonging to another patient', async () => {
    const service = makeService();
    const insideWindow = new Date('2026-12-10T10:05:00+05:30');

    await expect(
      service.joinAsPatient({
        portalUserId: 'pu-1',
        patientId: 'pat-1',
        appointmentId: 'apt-owned-by-pat-2',
        meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
        now: insideWindow,
      }),
    ).rejects.toThrow(NotFoundException);
  });
});
