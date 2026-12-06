import {
  ConflictException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../src/common/redis/redis.service';
import { ExistingHmsAdapter } from '../src/modules/hms-adapter/existing-hms.adapter';

/**
 * Contract test verifying ExistingHmsAdapter against the live running HMS API (:4000):
 * - Directory & real-time slot queries
 * - Booking creation & idempotent replay
 * - 409 Double-booking rejection
 * - 422 Idempotency-Key payload mismatch rejection
 * - Reschedule & Cancel
 * - Circuit breaker opening when HMS is unreachable
 */
describe('ExistingHmsAdapter <-> Live HMS Contract Suite', () => {
  let adapter: ExistingHmsAdapter;
  const createdIds: string[] = [];

  const makeAdapter = (baseUrlOverride?: string) => {
    const config = {
      get: (key: string, fallback?: string) => {
        if (key === 'HMS_API_BASE_URL') {
          return baseUrlOverride || process.env.HMS_API_BASE_URL || 'http://127.0.0.1:4000/api/v1';
        }
        if (key === 'HMS_SERVICE_EMAIL') return process.env.HMS_SERVICE_EMAIL || 'bff.service@hospital.local';
        if (key === 'HMS_SERVICE_PASSWORD') return process.env.HMS_SERVICE_PASSWORD || 'Hospital@2026!';
        if (key === 'ENABLE_SLOT_TEMPLATE_FALLBACK') return 'false';
        return fallback;
      },
    } as unknown as ConfigService;

    const redisNoop = {
      getJson: async () => null,
      setJson: async () => undefined,
    } as unknown as RedisService;

    return new ExistingHmsAdapter(config, redisNoop);
  };

  beforeAll(() => {
    adapter = makeAdapter();
  });

  afterAll(async () => {
    for (const id of createdIds) {
      await adapter.cancelAppointment(id, 'Contract test cleanup').catch(() => undefined);
    }
  });

  it('verifies slots, booking, idempotent replay, 409 double-booking, 422 mismatch, reschedule, and cancel against live HMS', async () => {
    const departments = await adapter.getDepartments();
    expect(departments.length).toBeGreaterThanOrEqual(7);

    const doctors = await adapter.getDoctors();
    const drSmith = doctors.find((d) => d.email === 'doctor.smith@hospital.local');
    expect(drSmith).toBeDefined();

    // Pick a future weekday (2027-02-04 is Thursday)
    const testDate = '2027-02-04';
    const slotResult = await adapter.getSlots(drSmith!.id, testDate);
    expect(slotResult.onLeave).toBe(false);
    const freeSlot = slotResult.slots.find((s) => s.available);
    const secondSlot = slotResult.slots.find((s) => s.available && s.startTime !== freeSlot?.startTime);
    expect(freeSlot).toBeDefined();
    expect(secondSlot).toBeDefined();

    const patients = await adapter.getPatientByMobile('+919819901001');
    expect(patients.length).toBeGreaterThanOrEqual(1);
    const patient = patients[0]!;

    const idemKey = `contract-${Date.now()}`;
    const bookingInput = {
      patientId: patient.id,
      doctorId: drSmith!.id,
      departmentId: drSmith!.departmentId,
      branchId: freeSlot!.branchId!,
      appointmentDate: testDate,
      startTime: freeSlot!.startTime,
      endTime: freeSlot!.endTime,
      reason: 'Live HMS contract test',
    };

    const booked = await adapter.bookAppointment(bookingInput, idemKey);
    createdIds.push(booked.id);
    expect(booked.appointmentNumber).toMatch(/^APT-/);

    // 1. Idempotent replay with identical key + body returns same appointment ID
    const replayed = await adapter.bookAppointment(bookingInput, idemKey);
    expect(replayed.id).toBe(booked.id);

    // 2. 422 Idempotency-Key payload mismatch (same key + different slot)
    await expect(
      adapter.bookAppointment(
        {
          ...bookingInput,
          startTime: secondSlot!.startTime,
          endTime: secondSlot!.endTime,
        },
        idemKey,
      ),
    ).rejects.toThrow(UnprocessableEntityException);

    // 3. 409 Double-booking rejection (different key targeting already-booked slot)
    await expect(
      adapter.bookAppointment(bookingInput, `contract-double-${Date.now()}`),
    ).rejects.toThrow(ConflictException);

    // 4. Reschedule & Cancel
    const rescheduled = await adapter.rescheduleAppointment(booked.id, {
      appointmentDate: testDate,
      startTime: secondSlot!.startTime,
      endTime: secondSlot!.endTime,
      rescheduleReason: 'Contract test reschedule',
    });
    expect(rescheduled.startTime).toBe(secondSlot!.startTime);

    const cancelled = await adapter.cancelAppointment(booked.id, 'Contract test cancel');
    expect(cancelled.status).toBe('CANCELLED');
    createdIds.length = 0;

    // 5. Phase 5A Step A2 Scoped Patient Portal Reads
    const [visits, prescriptions, labResults, radiologyReports, invoices] = await Promise.all([
      adapter.getPatientVisits(patient.id),
      adapter.getPatientPrescriptions(patient.id),
      adapter.getPatientLabResults(patient.id),
      adapter.getPatientRadiologyReports(patient.id),
      adapter.getPatientInvoices(patient.id),
    ]);
    expect(Array.isArray(visits)).toBe(true);
    expect(Array.isArray(prescriptions)).toBe(true);
    expect(Array.isArray(labResults)).toBe(true);
    expect(Array.isArray(radiologyReports)).toBe(true);
    expect(Array.isArray(invoices)).toBe(true);

    // 6. Phase 5B Live HMS Payment Write-Back (if open invoice exists for seeded patient)
    const openInv = invoices.find((i) => i.balanceAmountInr >= 1);
    if (openInv) {
      const payIdem = `contract-pay-${Date.now()}`;
      const payRes = await adapter.recordInvoicePayment(
        openInv.id,
        {
          amount: 1,
          mode: 'UPI',
          transactionRef: `pay_contract_${Date.now()}`,
          notes: 'Live HMS contract partial payment',
        },
        payIdem,
      );
      expect(payRes.payment.receiptNumber).toMatch(/^REC-/);

      const payReplay = await adapter.recordInvoicePayment(
        openInv.id,
        {
          amount: 1,
          mode: 'UPI',
          transactionRef: payRes.payment.transactionRef,
          notes: 'Live HMS contract partial payment',
        },
        payIdem,
      );
      expect(payReplay.payment.id).toBe(payRes.payment.id);
    }
  });

  it('opens the circuit breaker when HMS is unreachable', async () => {
    const downAdapter = makeAdapter('http://127.0.0.1:49999/api/v1');

    // Trigger threshold (5 failures) against closed port
    for (let i = 0; i < 5; i += 1) {
      await expect(downAdapter.getDepartments()).rejects.toThrow(ServiceUnavailableException);
    }

    expect(downAdapter.getCircuitState()).toBe('OPEN');

    // Subsequent call short-circuits cleanly via CircuitOpenError -> ServiceUnavailableException
    await expect(downAdapter.getDepartments()).rejects.toThrow(ServiceUnavailableException);
  });
});
