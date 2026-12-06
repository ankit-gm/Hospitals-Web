export interface HmsDepartment {
  id: string;
  code: string;
  name: string;
  description?: string;
}

export interface HmsDoctor {
  id: string;
  firstName: string;
  lastName: string;
  email?: string;
  departmentId: string;
  departmentName: string;
  departmentCode?: string;
  specialization: string;
  qualification: string;
  consultationFeeInr: number;
}

export interface HmsSlot {
  startTime: string;
  endTime: string;
  branchId?: string;
  maxPerSlot?: number;
  bookedCount?: number;
  remainingCapacity?: number;
  available: boolean;
}

export interface HmsSlotsDayResult {
  doctorId: string;
  date: string;
  onLeave: boolean;
  leaveReason: string | null;
  slots: HmsSlot[];
}

export interface HmsPatientSummary {
  id: string;
  uhid: string;
  firstName: string;
  lastName: string;
  mobileMasked: string;
  branchId?: string;
}

export interface HmsPatientUpsertInput {
  mobileE164: string;
  uhid?: string;
  firstName: string;
  lastName: string;
  dateOfBirth?: string;
  gender?: 'MALE' | 'FEMALE' | 'OTHER';
  branchId: string;
}

export interface HmsPatientMatchResult {
  matched: boolean;
  patient: HmsPatientSummary | null;
}

export interface HmsBookAppointmentInput {
  patientId: string;
  doctorId: string;
  departmentId: string;
  branchId: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  reason: string;
}

export interface HmsRescheduleInput {
  appointmentDate: string;
  startTime: string;
  endTime: string;
  rescheduleReason: string;
}

export interface HmsAppointment {
  id: string;
  appointmentNumber: string;
  patientId: string;
  doctorId: string;
  departmentId: string;
  branchId: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  status: string;
}

export interface HmsVisitSummary {
  id: string;
  encounterNumber: string;
  type: string;
  status: string;
  registeredAt: string;
  completedAt: string | null;
  doctorName: string;
  departmentName: string;
  chiefComplaint: string | null;
  assessment: string | null;
  planAdvice: string | null;
  followUpDate: string | null;
}

export interface HmsPrescriptionSummary {
  id: string;
  prescriptionNumber: string;
  encounterNumber: string;
  status: string;
  signedAt: string | null;
  createdAt: string;
  doctorName: string;
  items: Array<{
    id: string;
    medicineName: string;
    form: string;
    strength: string;
    dosage: string;
    frequency: string;
    duration: string;
    route: string;
    instructions: string | null;
    quantityPrescribed: number;
  }>;
}

export interface HmsLabOrderSummary {
  id: string;
  orderNumber: string;
  status: string;
  orderedAt: string;
  completedAt: string | null;
  tests: Array<{
    itemId: string;
    testCode: string;
    testName: string;
    category: string;
    result: {
      id: string;
      numericValue: number | null;
      textValue: string | null;
      unit: string | null;
      referenceRange: string | null;
      flag: string;
      isCritical: boolean;
      releasedAt: string | null;
      notes: string | null;
    } | null;
  }>;
}

export interface HmsRadiologyReportSummary {
  id: string;
  orderNumber: string;
  status: string;
  performedAt: string | null;
  createdAt: string;
  testCode: string;
  testName: string;
  modality: string;
  bodyPart: string;
  report: {
    id: string;
    findings: string;
    impression: string;
    recommendations: string | null;
    isNormal: boolean;
    reportedAt: string;
    verifiedAt: string | null;
    radiologistName: string;
  } | null;
  attachments: Array<{
    id: string;
    originalName: string;
    mimeType: string;
    fileSize: number;
    uploadedAt: string;
  }>;
}

export interface HmsRadiologyAttachmentData {
  id: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
  uploadedAt: string;
  contentBase64: string | null;
}

export interface HmsInvoiceSummary {
  id: string;
  invoiceNumber: string;
  status: string;
  subtotalInr: number;
  discountTotalInr: number;
  taxTotalInr: number;
  totalAmountInr: number;
  paidAmountInr: number;
  balanceAmountInr: number;
  supportsPartialPayment?: boolean;
  createdAt: string;
  finalizedAt: string | null;
  items: Array<{
    id: string;
    name: string;
    category: string;
    unitPriceInr: number;
    quantity: number;
    discountAmountInr: number;
    taxAmountInr: number;
    totalAmountInr: number;
  }>;
  payments: Array<{
    id: string;
    receiptNumber: string;
    amountInr: number;
    mode: string;
    transactionRef: string | null;
    receivedAt: string;
  }>;
}

export interface HmsRecordPaymentInput {
  amount: number;
  mode: 'UPI' | 'CARD' | 'NETBANKING' | 'WALLET';
  transactionRef: string;
  notes?: string;
}

export interface HmsRecordedPaymentResult {
  payment: {
    id: string;
    receiptNumber: string;
    amount: number;
    mode: string;
    transactionRef: string;
  };
  invoice: {
    id: string;
    invoiceNumber: string;
    status: string;
    paidAmount: number;
    balanceAmount: number;
  };
}

export interface HmsAdapter {
  getDepartments(branchId?: string): Promise<HmsDepartment[]>;
  getDoctors(filter?: { departmentId?: string; branchId?: string }): Promise<HmsDoctor[]>;
  getSlots(doctorId: string, date: string, branchId?: string): Promise<HmsSlotsDayResult>;
  getPatientByMobile(mobileE164: string): Promise<HmsPatientSummary[]>;
  getPatientByUhid(uhid: string): Promise<HmsPatientSummary | null>;
  createOrMatchPatient(
    input: HmsPatientUpsertInput,
    idempotencyKey: string,
  ): Promise<HmsPatientMatchResult>;
  bookAppointment(
    input: HmsBookAppointmentInput,
    idempotencyKey: string,
  ): Promise<HmsAppointment>;
  rescheduleAppointment(
    appointmentId: string,
    input: HmsRescheduleInput,
    idempotencyKey?: string,
  ): Promise<HmsAppointment>;
  cancelAppointment(
    appointmentId: string,
    reason: string,
    idempotencyKey?: string,
  ): Promise<HmsAppointment>;
  getAppointmentsByPatient(patientId: string): Promise<HmsAppointment[]>;
  getPatientVisits(patientId: string): Promise<HmsVisitSummary[]>;
  getPatientPrescriptions(patientId: string): Promise<HmsPrescriptionSummary[]>;
  getPatientLabResults(patientId: string): Promise<HmsLabOrderSummary[]>;
  getPatientRadiologyReports(patientId: string): Promise<HmsRadiologyReportSummary[]>;
  getPatientRadiologyAttachment(
    patientId: string,
    attachmentId: string,
  ): Promise<HmsRadiologyAttachmentData>;
  getPatientInvoices(patientId: string): Promise<HmsInvoiceSummary[]>;
  recordInvoicePayment(
    invoiceId: string,
    input: HmsRecordPaymentInput,
    idempotencyKey: string,
  ): Promise<HmsRecordedPaymentResult>;
}

export const HMS_ADAPTER_TOKEN = Symbol('HMS_ADAPTER_TOKEN');
