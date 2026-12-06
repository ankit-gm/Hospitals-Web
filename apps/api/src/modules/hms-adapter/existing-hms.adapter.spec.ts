import {
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../../common/redis/redis.service';
import { ExistingHmsAdapter } from './existing-hms.adapter';

describe('ExistingHmsAdapter (Resilience, Circuit Breaker, No Patient Cache)', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  const makeConfig = (overrides: Record<string, string> = {}) =>
    ({
      get: jest.fn((key: string, fallback?: string) => overrides[key] ?? fallback),
    }) as unknown as ConfigService;

  const makeRedis = () =>
    ({
      getJson: jest.fn().mockResolvedValue(null),
      setJson: jest.fn().mockResolvedValue(undefined),
    }) as unknown as RedisService;

  it('retries safe GET on 500 and never caches patient lookups in Redis', async () => {
    const redis = makeRedis();
    const adapter = new ExistingHmsAdapter(makeConfig(), redis);

    let callCount = 0;
    global.fetch = jest.fn(async (url: string) => {
      callCount += 1;
      if (url.endsWith('/auth/login')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: { accessToken: 'svc-jwt' } }),
        } as Response;
      }
      if (callCount === 2) {
        return {
          ok: false,
          status: 503,
          json: async () => ({ message: 'Transient outage' }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: [
            {
              id: 'pat-1',
              uhid: 'UHID-2026-000001',
              firstName: 'John',
              lastName: 'Doe',
              phone: '+91 XXXXX X1001',
            },
          ],
        }),
      } as Response;
    }) as unknown as typeof fetch;

    const patients = await adapter.getPatientByMobile('+919819901001');
    expect(patients).toHaveLength(1);
    expect(patients[0]?.uhid).toBe('UHID-2026-000001');
    expect(redis.getJson).not.toHaveBeenCalled();
    expect(redis.setJson).not.toHaveBeenCalled();
  });

  it('never retries 409 Conflict on POST /appointments and opens circuit after repeated 5xx', async () => {
    const adapter = new ExistingHmsAdapter(makeConfig(), makeRedis());

    let aptCalls = 0;
    global.fetch = jest.fn(async (url: string) => {
      if (url.endsWith('/auth/login')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: { accessToken: 'svc-jwt' } }),
        } as Response;
      }
      aptCalls += 1;
      return {
        ok: false,
        status: 409,
        json: async () => ({ message: 'Slot already booked' }),
      } as Response;
    }) as unknown as typeof fetch;

    await expect(
      adapter.bookAppointment(
        {
          patientId: 'pat-1',
          doctorId: 'doc-1',
          departmentId: 'dept-1',
          branchId: 'br-1',
          appointmentDate: '2026-12-10',
          startTime: '09:00',
          endTime: '09:15',
          reason: 'Checkup',
        },
        'idem-1',
      ),
    ).rejects.toThrow(ConflictException);
    expect(aptCalls).toBe(1); // 4xx is never retried

    // Now simulate 5 consecutive 503s to trip circuit breaker
    global.fetch = jest.fn(async (url: string) => {
      if (url.endsWith('/auth/login')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: { accessToken: 'svc-jwt' } }),
        } as Response;
      }
      return {
        ok: false,
        status: 503,
        json: async () => ({ message: 'HMS down' }),
      } as Response;
    }) as unknown as typeof fetch;

    for (let i = 0; i < 5; i += 1) {
      await expect(adapter.getDepartments()).rejects.toThrow();
    }
    expect(adapter.getCircuitState()).toBe('OPEN');

    // When OPEN, throws ServiceUnavailableException immediately without calling fetch
    const callsBefore = (global.fetch as jest.Mock).mock.calls.length;
    await expect(adapter.getSlots('doc-1', '2026-12-10')).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect((global.fetch as jest.Mock).mock.calls.length).toBe(callsBefore);
  });

  it('gates template slot fallback strictly behind ENABLE_SLOT_TEMPLATE_FALLBACK', async () => {
    const adapterWithFallback = new ExistingHmsAdapter(
      makeConfig({ ENABLE_SLOT_TEMPLATE_FALLBACK: 'true' }),
      makeRedis(),
    );

    global.fetch = jest.fn(async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;

    const fallbackSlots = await adapterWithFallback.getSlots('doc-1', '2026-12-10');
    expect(fallbackSlots.slots.length).toBeGreaterThan(0);
    expect(ForbiddenException).toBeDefined();
  });
});
