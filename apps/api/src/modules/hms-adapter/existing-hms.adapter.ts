import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { buildSignedPortalAssertionHeader } from '../../common/security/portal-assertion.context';
import { RedisService } from '../../common/redis/redis.service';
import {
  CircuitOpenError,
  HmsCircuitBreaker,
  HmsHttpError,
  withRetries,
} from './circuit-breaker';
import {
  HmsAdapter,
  HmsAppointment,
  HmsBookAppointmentInput,
  HmsDepartment,
  HmsDoctor,
  HmsInvoiceSummary,
  HmsLabOrderSummary,
  HmsPatientMatchResult,
  HmsPatientSummary,
  HmsPatientUpsertInput,
  HmsPrescriptionSummary,
  HmsRadiologyAttachmentData,
  HmsRadiologyReportSummary,
  HmsRecordPaymentInput,
  HmsRecordedPaymentResult,
  HmsRescheduleInput,
  HmsSlot,
  HmsSlotsDayResult,
  HmsVisitSummary,
} from './hms-adapter.interface';

function assertSafeHmsId(value: string, label: string): string {
  const clean = value?.trim();
  if (!clean || clean.length > 120 || !/^[a-zA-Z0-9._:-]+$/.test(clean) || clean.includes('..')) {
    throw new BadRequestException(`Invalid ${label} identifier format`);
  }
  return encodeURIComponent(clean);
}

@Injectable()
export class ExistingHmsAdapter implements HmsAdapter {
  private readonly logger = new Logger(ExistingHmsAdapter.name);
  private readonly breaker = new HmsCircuitBreaker(5, 30_000);
  private accessToken: string | null = null;
  private tokenExpiresAt = 0;

  constructor(
    private readonly configService: ConfigService,
    private readonly redis: RedisService,
  ) {}

  getCircuitState() {
    return this.breaker.getState();
  }

  private get baseUrl(): string {
    return this.configService.get<string>('HMS_API_BASE_URL', 'http://localhost:4000/api/v1');
  }

  private async authenticate(): Promise<string> {
    if (this.accessToken && Date.now() < this.tokenExpiresAt - 15_000) {
      return this.accessToken;
    }

    const email = this.configService.get<string>('HMS_SERVICE_EMAIL', 'bff.service@hospital.local');
    const password = this.configService.get<string>('HMS_SERVICE_PASSWORD', 'Hospital@2026!');

    const res = await fetch(`${this.baseUrl}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'HospitalWebsiteBFF',
      },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      throw new HmsHttpError(res.status, `HMS service login failed (${res.status})`);
    }

    const json = (await res.json()) as { data?: { accessToken?: string } };
    const token = json.data?.accessToken;
    if (!token) {
      throw new HmsHttpError(500, 'HMS service login returned no accessToken');
    }

    this.accessToken = token;
    this.tokenExpiresAt = Date.now() + 14 * 60 * 1000;
    return token;
  }

  private async request<T>(options: {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH';
    path: string;
    body?: unknown;
    idempotencyKey?: string;
    timeoutMs?: number;
  }): Promise<T> {
    const allowRetry = options.method === 'GET' || Boolean(options.idempotencyKey);
    const timeoutMs = options.timeoutMs ?? (options.method === 'GET' ? 3000 : 5000);

    try {
      return await this.breaker.execute(() =>
        withRetries({
          allowRetry,
          maxAttempts: 3,
          fn: async () => {
            const token = await this.authenticate();
            const assertionSecret = this.configService.get<string>(
              'BFF_PORTAL_ASSERTION_SECRET',
              'dev-bff-portal-assertion-secret',
            );
            const assertionHeader = buildSignedPortalAssertionHeader(assertionSecret);
            const res = await fetch(`${this.baseUrl}${options.path}`, {
              method: options.method,
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
                'X-Requested-With': 'HospitalWebsiteBFF',
                ...(assertionHeader ? { 'X-Portal-User-Assertion': assertionHeader } : {}),
                ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
              },
              body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
              signal: AbortSignal.timeout(timeoutMs),
            });

            if (res.status === 401) {
              this.accessToken = null;
              throw new HmsHttpError(401, 'HMS token expired or unauthorized');
            }

            const payload = (await res.json().catch(() => ({}))) as {
              data?: T;
              message?: string;
            };

            if (!res.ok) {
              throw new HmsHttpError(res.status, payload.message || `HMS HTTP ${res.status}`);
            }

            return (payload.data ?? (payload as unknown as T));
          },
        }),
      );
    } catch (err) {
      if (err instanceof CircuitOpenError) {
        throw new ServiceUnavailableException('Hospital Management System temporarily unavailable');
      }
      if (err instanceof HmsHttpError) {
        if (err.statusCode === 400) throw new BadRequestException(err.message);
        if (err.statusCode === 404) throw new NotFoundException(err.message);
        if (err.statusCode === 409) throw new ConflictException(err.message);
        if (err.statusCode === 422) throw new UnprocessableEntityException(err.message);
        throw new HttpException(err.message, err.statusCode);
      }
      throw new ServiceUnavailableException('Failed to communicate with HMS');
    }
  }

  async getDepartments(): Promise<HmsDepartment[]> {
    const cacheKey = 'hms:dir:departments';
    const cached = await this.redis.getJson<HmsDepartment[]>(cacheKey);
    if (cached) return cached;

    const data = await this.request<Array<{ id: string; code: string; name: string; description?: string }>>({
      method: 'GET',
      path: '/departments',
    });

    const mapped: HmsDepartment[] = data.map((d) => ({
      id: d.id,
      code: d.code,
      name: d.name,
      description: d.description,
    }));
    await this.redis.setJson(cacheKey, mapped, 300);
    return mapped;
  }

  async getDoctors(filter?: { departmentId?: string; branchId?: string }): Promise<HmsDoctor[]> {
    const cacheKey = `hms:dir:doctors:${filter?.departmentId ?? 'all'}:${filter?.branchId ?? 'all'}`;
    const cached = await this.redis.getJson<HmsDoctor[]>(cacheKey);
    if (cached) return cached;

    const params = new URLSearchParams({ role: 'DOCTOR', limit: '100' });
    if (filter?.departmentId) params.set('departmentId', filter.departmentId);
    if (filter?.branchId) params.set('branchId', filter.branchId);

    const res = await this.request<
      | { items?: Array<Record<string, any>>; data?: Array<Record<string, any>> }
      | Array<Record<string, any>>
    >({
      method: 'GET',
      path: `/users?${params.toString()}`,
    });

    const rows = Array.isArray(res) ? res : (res.items ?? res.data ?? []);
    const mapped: HmsDoctor[] = rows.map((u) => ({
      id: u.id,
      firstName: u.firstName,
      lastName: u.lastName,
      email: u.email,
      departmentId: u.department?.id ?? u.departmentId ?? '',
      departmentName: u.department?.name ?? '',
      departmentCode: u.department?.code,
      specialization: u.doctorProfile?.specialization ?? 'Consultant',
      qualification: u.doctorProfile?.qualification ?? 'MBBS',
      consultationFeeInr: Number(u.doctorProfile?.consultationFee ?? 500),
    }));

    await this.redis.setJson(cacheKey, mapped, 300);
    return mapped;
  }

  async getSlots(doctorId: string, date: string, branchId?: string): Promise<HmsSlotsDayResult> {
    const params = new URLSearchParams({ doctorId, date });
    if (branchId) params.set('branchId', branchId);

    try {
      return await this.request<HmsSlotsDayResult>({
        method: 'GET',
        path: `/appointments/slots?${params.toString()}`,
      });
    } catch (err) {
      const templateFallbackEnabled =
        this.configService.get<string>('ENABLE_SLOT_TEMPLATE_FALLBACK', 'false') === 'true';

      if (!templateFallbackEnabled) {
        throw err;
      }

      this.logger.warn(
        `HMS slots unavailable and ENABLE_SLOT_TEMPLATE_FALLBACK=true; returning gated template slots`,
      );
      const slots: HmsSlot[] = [];
      for (let mins = 9 * 60; mins < 13 * 60; mins += 15) {
        const startTime = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
        const endMins = mins + 15;
        const endTime = `${String(Math.floor(endMins / 60)).padStart(2, '0')}:${String(endMins % 60).padStart(2, '0')}`;
        slots.push({ startTime, endTime, available: true });
      }
      return { doctorId, date, onLeave: false, leaveReason: null, slots };
    }
  }

  // Strictly NEVER cached in Redis
  async getPatientByMobile(mobileE164: string): Promise<HmsPatientSummary[]> {
    const rows = await this.request<Array<Record<string, any>>>({
      method: 'GET',
      path: `/patients/lookup?mobile=${encodeURIComponent(mobileE164)}`,
    });

    return rows.map((p) => ({
      id: p.id,
      uhid: p.uhid,
      firstName: p.firstName,
      lastName: p.lastName,
      mobileMasked: p.phone,
      branchId: p.branchId,
    }));
  }

  // Strictly NEVER cached in Redis
  async getPatientByUhid(uhid: string): Promise<HmsPatientSummary | null> {
    const rows = await this.request<Array<Record<string, any>>>({
      method: 'GET',
      path: `/patients/lookup?uhid=${encodeURIComponent(uhid)}`,
    });
    const p = rows[0];
    if (!p) return null;
    return {
      id: p.id,
      uhid: p.uhid,
      firstName: p.firstName,
      lastName: p.lastName,
      mobileMasked: p.phone,
      branchId: p.branchId,
    };
  }

  async createOrMatchPatient(input: HmsPatientUpsertInput): Promise<HmsPatientMatchResult> {
    if (input.uhid) {
      const byUhid = await this.getPatientByUhid(input.uhid);
      if (byUhid) return { matched: true, patient: byUhid };
    }
    const byMobile = await this.getPatientByMobile(input.mobileE164);
    if (byMobile[0]) {
      return { matched: true, patient: byMobile[0] };
    }
    // WEBSITE_BFF is intentionally read-only on patients; new patients queue for front-desk UHID creation
    return { matched: false, patient: null };
  }

  async bookAppointment(
    input: HmsBookAppointmentInput,
    idempotencyKey: string,
  ): Promise<HmsAppointment> {
    return this.request<HmsAppointment>({
      method: 'POST',
      path: '/appointments',
      body: input,
      idempotencyKey,
    });
  }

  async rescheduleAppointment(
    appointmentId: string,
    input: HmsRescheduleInput,
    idempotencyKey?: string,
  ): Promise<HmsAppointment> {
    return this.request<HmsAppointment>({
      method: 'PUT',
      path: `/appointments/${encodeURIComponent(appointmentId)}/reschedule`,
      body: input,
      idempotencyKey,
    });
  }

  async cancelAppointment(
    appointmentId: string,
    reason: string,
    idempotencyKey?: string,
  ): Promise<HmsAppointment> {
    const res = await this.request<Partial<HmsAppointment> & { appointmentId?: string }>({
      method: 'PATCH',
      path: `/appointments/${encodeURIComponent(appointmentId)}/cancel`,
      body: { cancellationReason: reason },
      idempotencyKey,
    });

    if (res.status && res.id) {
      return res as HmsAppointment;
    }

    return {
      id: res.appointmentId ?? res.id ?? appointmentId,
      appointmentNumber: res.appointmentNumber ?? '',
      patientId: res.patientId ?? '',
      doctorId: res.doctorId ?? '',
      departmentId: res.departmentId ?? '',
      branchId: res.branchId ?? '',
      appointmentDate: res.appointmentDate ?? '',
      startTime: res.startTime ?? '',
      endTime: res.endTime ?? '',
      status: res.status ?? 'CANCELLED',
    };
  }

  // Strictly NEVER cached in Redis
  async getAppointmentsByPatient(patientId: string): Promise<HmsAppointment[]> {
    const res = await this.request<{ items?: HmsAppointment[] } | HmsAppointment[]>({
      method: 'GET',
      path: `/appointments?patientId=${encodeURIComponent(patientId)}`,
    });
    return Array.isArray(res) ? res : (res.items ?? []);
  }

  // Scoped patient records (Strictly NEVER cached in Redis)
  async getPatientVisits(patientId: string): Promise<HmsVisitSummary[]> {
    const safeId = assertSafeHmsId(patientId, 'patientId');
    return this.request<HmsVisitSummary[]>({
      method: 'GET',
      path: `/bff/patients/${safeId}/visits`,
    });
  }

  async getPatientPrescriptions(patientId: string): Promise<HmsPrescriptionSummary[]> {
    const safeId = assertSafeHmsId(patientId, 'patientId');
    return this.request<HmsPrescriptionSummary[]>({
      method: 'GET',
      path: `/bff/patients/${safeId}/prescriptions`,
    });
  }

  async getPatientLabResults(patientId: string): Promise<HmsLabOrderSummary[]> {
    const safeId = assertSafeHmsId(patientId, 'patientId');
    return this.request<HmsLabOrderSummary[]>({
      method: 'GET',
      path: `/bff/patients/${safeId}/lab-results`,
    });
  }

  async getPatientRadiologyReports(patientId: string): Promise<HmsRadiologyReportSummary[]> {
    const safeId = assertSafeHmsId(patientId, 'patientId');
    return this.request<HmsRadiologyReportSummary[]>({
      method: 'GET',
      path: `/bff/patients/${safeId}/radiology-reports`,
    });
  }

  async getPatientRadiologyAttachment(
    patientId: string,
    attachmentId: string,
  ): Promise<HmsRadiologyAttachmentData> {
    const safePatientId = assertSafeHmsId(patientId, 'patientId');
    const safeAttachmentId = assertSafeHmsId(attachmentId, 'attachmentId');
    return this.request<HmsRadiologyAttachmentData>({
      method: 'GET',
      path: `/bff/patients/${safePatientId}/radiology-attachments/${safeAttachmentId}`,
    });
  }

  async getPatientInvoices(patientId: string): Promise<HmsInvoiceSummary[]> {
    const safeId = assertSafeHmsId(patientId, 'patientId');
    return this.request<HmsInvoiceSummary[]>({
      method: 'GET',
      path: `/bff/patients/${safeId}/invoices`,
    });
  }

  async recordInvoicePayment(
    invoiceId: string,
    input: HmsRecordPaymentInput,
    idempotencyKey: string,
  ): Promise<HmsRecordedPaymentResult> {
    const safeInvoiceId = assertSafeHmsId(invoiceId, 'invoiceId');
    return this.request<HmsRecordedPaymentResult>({
      method: 'POST',
      path: `/billing/invoices/${safeInvoiceId}/payments`,
      body: input,
      idempotencyKey,
    });
  }
}
