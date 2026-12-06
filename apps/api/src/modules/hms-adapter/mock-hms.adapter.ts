import crypto from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { maskMobile } from '@hospital-website/shared';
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

@Injectable()
export class MockHmsAdapter implements HmsAdapter {
  private readonly departments: HmsDepartment[] = [
    { id: 'hms-dept-card', code: 'CARD', name: 'Cardiology', description: 'Heart & cardiovascular care' },
    { id: 'hms-dept-neur', code: 'NEUR', name: 'Neurology', description: 'Brain & spine disorders' },
    { id: 'hms-dept-onco', code: 'ONCO', name: 'Oncology', description: 'Cancer & infusion care' },
    { id: 'hms-dept-orth', code: 'ORTH', name: 'Orthopedics', description: 'Joint & musculoskeletal care' },
    { id: 'hms-dept-gmed', code: 'GMED', name: 'General Medicine', description: 'Internal medicine' },
    { id: 'hms-dept-pedi', code: 'PEDI', name: 'Pediatrics', description: 'Children & NICU care' },
    { id: 'hms-dept-emer', code: 'EMER', name: 'Emergency & Trauma', description: '24/7 emergency care' },
  ];

  private readonly doctors: HmsDoctor[] = [
    {
      id: 'hms-doc-marcus-smith',
      firstName: 'Marcus',
      lastName: 'Smith',
      email: 'doctor.smith@hospital.local',
      departmentId: 'hms-dept-card',
      departmentName: 'Cardiology',
      departmentCode: 'CARD',
      specialization: 'Interventional Cardiology',
      qualification: 'MBBS, MD, FACC',
      consultationFeeInr: 800,
    },
    {
      id: 'hms-doc-priya-nair',
      firstName: 'Priya',
      lastName: 'Nair',
      email: 'doctor.priya@hospital.local',
      departmentId: 'hms-dept-neur',
      departmentName: 'Neurology',
      departmentCode: 'NEUR',
      specialization: 'Stroke & Neuro-Electrophysiology',
      qualification: 'MBBS, MD, DM (Neurology)',
      consultationFeeInr: 900,
    },
    {
      id: 'hms-doc-kavita-rao',
      firstName: 'Kavita',
      lastName: 'Rao',
      email: 'doctor.kavita@hospital.local',
      departmentId: 'hms-dept-onco',
      departmentName: 'Oncology',
      departmentCode: 'ONCO',
      specialization: 'Medical Oncology & Immunotherapy',
      qualification: 'MBBS, MD, DM (Medical Oncology)',
      consultationFeeInr: 1100,
    },
    {
      id: 'hms-doc-rohan-deshmukh',
      firstName: 'Rohan',
      lastName: 'Deshmukh',
      email: 'doctor.rohan@hospital.local',
      departmentId: 'hms-dept-orth',
      departmentName: 'Orthopedics',
      departmentCode: 'ORTH',
      specialization: 'Robotic Joint Replacement & Arthroscopy',
      qualification: 'MBBS, MS (Ortho)',
      consultationFeeInr: 850,
    },
    {
      id: 'hms-doc-rachel-ray',
      firstName: 'Vikram',
      lastName: 'Rao',
      email: 'doctor.vikram@hospital.local',
      departmentId: 'hms-dept-gmed',
      departmentName: 'General Medicine',
      departmentCode: 'GMED',
      specialization: 'Internal Medicine & Diabetology',
      qualification: 'MBBS, MD (General Medicine)',
      consultationFeeInr: 700,
    },
    {
      id: 'hms-doc-meera-joshi',
      firstName: 'Meera',
      lastName: 'Joshi',
      email: 'doctor.meera@hospital.local',
      departmentId: 'hms-dept-pedi',
      departmentName: 'Pediatrics',
      departmentCode: 'PEDI',
      specialization: 'Pediatrics & Neonatology',
      qualification: 'MBBS, MD (Pediatrics)',
      consultationFeeInr: 650,
    },
    {
      id: 'hms-doc-anil-kapoor',
      firstName: 'Arjun',
      lastName: 'Kulkarni',
      email: 'doctor.arjun@hospital.local',
      departmentId: 'hms-dept-emer',
      departmentName: 'Emergency & Trauma',
      departmentCode: 'EMER',
      specialization: 'Emergency & Trauma Medicine',
      qualification: 'MBBS, MD (Emergency Medicine)',
      consultationFeeInr: 750,
    },
  ];

  private readonly patients = new Map<string, HmsPatientSummary & { mobileE164: string }>([
    [
      'mock-pat-john',
      {
        id: 'mock-pat-john',
        uhid: 'UHID-2026-000001',
        firstName: 'John',
        lastName: 'Doe',
        mobileE164: '+919819901001',
        mobileMasked: maskMobile('+919819901001'),
        branchId: 'mock-branch-main',
      },
    ],
    [
      'mock-pat-priya',
      {
        id: 'mock-pat-priya',
        uhid: 'UHID-2026-000002',
        firstName: 'Ananya',
        lastName: 'Doe',
        mobileE164: '+919819901002',
        mobileMasked: maskMobile('+919819901002'),
        branchId: 'mock-branch-main',
      },
    ],
  ]);

  private readonly appointments = new Map<string, HmsAppointment>();
  private readonly idempotencyStore = new Map<string, { hash: string; value: HmsAppointment }>();
  private readonly mockInvoices = new Map<string, HmsInvoiceSummary>();
  private readonly paymentIdempotencyStore = new Map<
    string,
    { hash: string; value: HmsRecordedPaymentResult }
  >();
  private aptSeq = 100;
  private recSeq = 100;

  async getDepartments(): Promise<HmsDepartment[]> {
    return this.departments;
  }

  async getDoctors(filter?: { departmentId?: string }): Promise<HmsDoctor[]> {
    if (!filter?.departmentId) return this.doctors;
    return this.doctors.filter((d) => d.departmentId === filter.departmentId);
  }

  async getSlots(doctorId: string, date: string, branchId = 'mock-branch-main'): Promise<HmsSlotsDayResult> {
    const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
    if (weekday === 0) {
      return { doctorId, date, onLeave: false, leaveReason: null, slots: [] };
    }

    const slots: HmsSlot[] = [];
    for (let mins = 9 * 60; mins < 13 * 60; mins += 15) {
      const startTime = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
      const endMins = mins + 15;
      const endTime = `${String(Math.floor(endMins / 60)).padStart(2, '0')}:${String(endMins % 60).padStart(2, '0')}`;

      const bookedCount = Array.from(this.appointments.values()).filter(
        (a) =>
          a.doctorId === doctorId &&
          a.appointmentDate === date &&
          a.startTime === startTime &&
          a.status !== 'CANCELLED' &&
          a.status !== 'NO_SHOW',
      ).length;

      slots.push({
        startTime,
        endTime,
        branchId,
        maxPerSlot: 1,
        bookedCount,
        remainingCapacity: Math.max(0, 1 - bookedCount),
        available: bookedCount < 1,
      });
    }

    return {
      doctorId,
      date,
      onLeave: false,
      leaveReason: null,
      slots,
    };
  }

  async getPatientByMobile(mobileE164: string): Promise<HmsPatientSummary[]> {
    return Array.from(this.patients.values())
      .filter((p) => p.mobileE164 === mobileE164)
      .map(({ mobileE164: _m, ...summary }) => summary);
  }

  async getPatientByUhid(uhid: string): Promise<HmsPatientSummary | null> {
    const found = Array.from(this.patients.values()).find(
      (p) => p.uhid.toLowerCase() === uhid.trim().toLowerCase(),
    );
    if (!found) return null;
    const { mobileE164: _m, ...summary } = found;
    return summary;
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

    const id = `mock-pat-${crypto.randomUUID().slice(0, 8)}`;
    this.aptSeq += 1;
    const newPatient = {
      id,
      uhid: `UHID-2026-${String(this.aptSeq).padStart(6, '0')}`,
      firstName: input.firstName,
      lastName: input.lastName,
      mobileE164: input.mobileE164,
      mobileMasked: maskMobile(input.mobileE164),
      branchId: input.branchId,
    };
    this.patients.set(id, newPatient);
    const { mobileE164: _m, ...summary } = newPatient;
    return { matched: false, patient: summary };
  }

  async bookAppointment(
    input: HmsBookAppointmentInput,
    idempotencyKey: string,
  ): Promise<HmsAppointment> {
    const hash = crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const existingIdem = this.idempotencyStore.get(idempotencyKey);
    if (existingIdem) {
      if (existingIdem.hash !== hash) {
        throw new UnprocessableEntityException('Idempotency-Key reused with different payload');
      }
      return existingIdem.value;
    }

    const conflict = Array.from(this.appointments.values()).find(
      (a) =>
        a.doctorId === input.doctorId &&
        a.appointmentDate === input.appointmentDate &&
        a.startTime === input.startTime &&
        a.status !== 'CANCELLED' &&
        a.status !== 'NO_SHOW',
    );
    if (conflict) {
      throw new ConflictException(`Slot ${input.startTime} on ${input.appointmentDate} is already booked`);
    }

    this.aptSeq += 1;
    const apt: HmsAppointment = {
      id: `mock-apt-${crypto.randomUUID().slice(0, 8)}`,
      appointmentNumber: `APT-2026-${String(this.aptSeq).padStart(5, '0')}`,
      patientId: input.patientId,
      doctorId: input.doctorId,
      departmentId: input.departmentId,
      branchId: input.branchId,
      appointmentDate: input.appointmentDate,
      startTime: input.startTime,
      endTime: input.endTime,
      status: 'SCHEDULED',
    };
    this.appointments.set(apt.id, apt);
    this.idempotencyStore.set(idempotencyKey, { hash, value: apt });
    return apt;
  }

  async rescheduleAppointment(
    appointmentId: string,
    input: HmsRescheduleInput,
  ): Promise<HmsAppointment> {
    const existing = this.appointments.get(appointmentId);
    if (!existing) throw new NotFoundException('Appointment not found');

    const conflict = Array.from(this.appointments.values()).find(
      (a) =>
        a.id !== appointmentId &&
        a.doctorId === existing.doctorId &&
        a.appointmentDate === input.appointmentDate &&
        a.startTime === input.startTime &&
        a.status !== 'CANCELLED',
    );
    if (conflict) throw new ConflictException('Target slot is already booked');

    const updated: HmsAppointment = {
      ...existing,
      appointmentDate: input.appointmentDate,
      startTime: input.startTime,
      endTime: input.endTime,
      status: 'CONFIRMED',
    };
    this.appointments.set(appointmentId, updated);
    return updated;
  }

  async cancelAppointment(appointmentId: string): Promise<HmsAppointment> {
    const existing = this.appointments.get(appointmentId);
    if (!existing) throw new NotFoundException('Appointment not found');
    const updated: HmsAppointment = { ...existing, status: 'CANCELLED' };
    this.appointments.set(appointmentId, updated);
    return updated;
  }

  async getAppointmentsByPatient(patientId: string): Promise<HmsAppointment[]> {
    const existing = Array.from(this.appointments.values()).filter((a) => a.patientId === patientId);
    if (existing.length > 0) return existing;

    // Seed an active today appointment for teleconsult/portal mock checks
    const today = new Date();
    const istOffsetMs = 330 * 60 * 1000;
    const istNow = new Date(today.getTime() + istOffsetMs);
    const startMin = Math.max(0, istNow.getUTCHours() * 60 + istNow.getUTCMinutes() - 5);
    const endMin = Math.min(23 * 60 + 45, startMin + 30);
    const fmt = (m: number) =>
      `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

    return [
      {
        id: `mock-apt-active-${patientId}`,
        appointmentNumber: 'APT-2026-00001',
        patientId,
        doctorId: 'hms-doc-marcus-smith',
        departmentId: 'hms-dept-card',
        branchId: 'mock-branch-main',
        appointmentDate: istNow.toISOString().slice(0, 10),
        startTime: fmt(startMin),
        endTime: fmt(endMin),
        status: 'CONFIRMED',
      },
    ];
  }

  async getPatientVisits(patientId: string): Promise<HmsVisitSummary[]> {
    if (!this.patients.has(patientId)) return [];
    return [
      {
        id: `visit-${patientId}-1`,
        encounterNumber: 'ENC-2026-000001',
        type: 'OPD',
        status: 'COMPLETED',
        registeredAt: '2026-11-20T05:00:00.000Z',
        completedAt: '2026-11-20T05:30:00.000Z',
        doctorName: 'Dr. Marcus Smith',
        departmentName: 'Cardiology',
        chiefComplaint: 'Annual cardiac wellness screening',
        assessment: 'Normal sinus rhythm, stable BP',
        planAdvice: 'Continue brisk walk 30 min daily; lipid profile annually',
        followUpDate: '2027-05-20T00:00:00.000Z',
      },
    ];
  }

  async getPatientPrescriptions(patientId: string): Promise<HmsPrescriptionSummary[]> {
    if (!this.patients.has(patientId)) return [];
    return [
      {
        id: `rx-${patientId}-1`,
        prescriptionNumber: 'RX-2026-000001',
        encounterNumber: 'ENC-2026-000001',
        status: 'SIGNED',
        signedAt: '2026-11-20T05:30:00.000Z',
        createdAt: '2026-11-20T05:25:00.000Z',
        doctorName: 'Dr. Marcus Smith',
        items: [
          {
            id: 'rxi-1',
            medicineName: 'Atorva 10 (Atorvastatin)',
            form: 'TABLET',
            strength: '10 mg',
            dosage: '1 tablet',
            frequency: '0-0-1',
            duration: '30 days',
            route: 'ORAL',
            instructions: 'Take after dinner',
            quantityPrescribed: 30,
          },
        ],
      },
    ];
  }

  async getPatientLabResults(patientId: string): Promise<HmsLabOrderSummary[]> {
    if (!this.patients.has(patientId)) return [];
    return [
      {
        id: `lab-${patientId}-1`,
        orderNumber: 'LAB-20261120-0001',
        status: 'VERIFIED',
        orderedAt: '2026-11-20T05:15:00.000Z',
        completedAt: '2026-11-20T09:00:00.000Z',
        tests: [
          {
            itemId: 'litem-1',
            testCode: 'CBC',
            testName: 'Complete Blood Count (Hemoglobin)',
            category: 'Hematology',
            result: {
              id: 'lres-1',
              numericValue: 14.2,
              textValue: null,
              unit: 'g/dL',
              referenceRange: '13.5 - 17.5',
              flag: 'NORMAL',
              isCritical: false,
              releasedAt: '2026-11-20T09:00:00.000Z',
              notes: 'Verified by Lab Supervisor',
            },
          },
        ],
      },
    ];
  }

  async getPatientRadiologyReports(patientId: string): Promise<HmsRadiologyReportSummary[]> {
    if (!this.patients.has(patientId)) return [];
    return [
      {
        id: `rad-${patientId}-1`,
        orderNumber: 'RAD-20261120-0001',
        status: 'VERIFIED',
        performedAt: '2026-11-20T06:00:00.000Z',
        createdAt: '2026-11-20T05:45:00.000Z',
        testCode: 'XR_CHEST_PA',
        testName: 'X-Ray Chest PA View',
        modality: 'XRAY',
        bodyPart: 'Chest',
        report: {
          id: 'rrep-1',
          findings: 'Clear lung fields bilaterally. Normal cardiothoracic ratio.',
          impression: 'Normal chest radiograph.',
          recommendations: 'No acute cardiopulmonary abnormality.',
          isNormal: true,
          reportedAt: '2026-11-20T07:30:00.000Z',
          verifiedAt: '2026-11-20T08:00:00.000Z',
          radiologistName: 'Dr. Rachel Ray',
        },
        attachments: [],
      },
    ];
  }

  async getPatientRadiologyAttachment(
    patientId: string,
    attachmentId: string,
  ): Promise<HmsRadiologyAttachmentData> {
    throw new NotFoundException(`Attachment ${attachmentId} not found for ${patientId}`);
  }

  private ensureMockInvoice(patientId: string): HmsInvoiceSummary {
    const id = `inv-${patientId}-1`;
    const existing = this.mockInvoices.get(id);
    if (existing) return existing;
    const inv: HmsInvoiceSummary = {
      id,
      invoiceNumber: 'INV-20261120-0001',
      status: 'FINALIZED',
      subtotalInr: 800,
      discountTotalInr: 0,
      taxTotalInr: 0,
      totalAmountInr: 800,
      paidAmountInr: 0,
      balanceAmountInr: 800,
      supportsPartialPayment: true,
      createdAt: '2026-11-20T05:00:00.000Z',
      finalizedAt: '2026-11-20T05:05:00.000Z',
      items: [
        {
          id: 'invi-1',
          name: 'OPD Cardiology Consultation - Dr. Marcus Smith',
          category: 'CONSULTATION',
          unitPriceInr: 800,
          quantity: 1,
          discountAmountInr: 0,
          taxAmountInr: 0,
          totalAmountInr: 800,
        },
      ],
      payments: [],
    };
    this.mockInvoices.set(id, inv);
    return inv;
  }

  async getPatientInvoices(patientId: string): Promise<HmsInvoiceSummary[]> {
    if (!this.patients.has(patientId)) return [];
    return [this.ensureMockInvoice(patientId)];
  }

  async recordInvoicePayment(
    invoiceId: string,
    input: HmsRecordPaymentInput,
    idempotencyKey: string,
  ): Promise<HmsRecordedPaymentResult> {
    const reqHash = crypto
      .createHash('sha256')
      .update(JSON.stringify({ invoiceId, ...input }))
      .digest('hex');

    const prev = this.paymentIdempotencyStore.get(idempotencyKey);
    if (prev) {
      if (prev.hash !== reqHash) {
        throw new UnprocessableEntityException('Idempotency-Key payload mismatch');
      }
      return prev.value;
    }

    const inv =
      this.mockInvoices.get(invoiceId) ||
      (() => {
        const match = invoiceId.match(/^inv-(.+)-1$/);
        if (match && this.patients.has(match[1]!)) {
          return this.ensureMockInvoice(match[1]!);
        }
        return undefined;
      })();

    if (!inv) {
      throw new NotFoundException(`Invoice ${invoiceId} not found`);
    }

    if (input.amount > inv.balanceAmountInr) {
      throw new ConflictException('Payment amount exceeds invoice balance');
    }

    this.recSeq += 1;
    const receiptNumber = `REC-2026-${String(this.recSeq).padStart(5, '0')}`;
    const payment = {
      id: `mock-pay-${crypto.randomUUID().slice(0, 8)}`,
      receiptNumber,
      amount: input.amount,
      mode: input.mode,
      transactionRef: input.transactionRef,
      receivedAt: new Date().toISOString(),
    };

    inv.payments.unshift({
      id: payment.id,
      receiptNumber,
      amountInr: input.amount,
      mode: input.mode,
      transactionRef: input.transactionRef,
      receivedAt: payment.receivedAt,
    });
    inv.paidAmountInr = Number((inv.paidAmountInr + input.amount).toFixed(2));
    inv.balanceAmountInr = Number(Math.max(0, inv.totalAmountInr - inv.paidAmountInr).toFixed(2));
    inv.status = inv.balanceAmountInr === 0 ? 'PAID' : 'PARTIALLY_PAID';

    const result: HmsRecordedPaymentResult = {
      payment: {
        id: payment.id,
        receiptNumber,
        amount: input.amount,
        mode: input.mode,
        transactionRef: input.transactionRef,
      },
      invoice: {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        status: inv.status,
        paidAmount: inv.paidAmountInr,
        balanceAmount: inv.balanceAmountInr,
      },
    };
    this.paymentIdempotencyStore.set(idempotencyKey, { hash: reqHash, value: result });
    return result;
  }
}
