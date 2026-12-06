export enum PortalRole {
  PATIENT = 'PATIENT',
  ADMIN = 'ADMIN',
  EDITOR = 'EDITOR',
  FRONT_DESK = 'FRONT_DESK',
}

export enum DpdpPurpose {
  APPOINTMENT_BOOKING = 'APPOINTMENT_BOOKING',
  PORTAL_ACCESS = 'PORTAL_ACCESS',
  ENQUIRY = 'ENQUIRY',
  FEEDBACK = 'FEEDBACK',
  MARKETING = 'MARKETING',
}

export enum BookingIntentStatus {
  INITIATED = 'INITIATED',
  PENDING_PAYMENT = 'PENDING_PAYMENT',
  CONFIRMED = 'CONFIRMED',
  SYNC_QUEUED = 'SYNC_QUEUED',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
}

export enum PaymentTransactionStatus {
  CREATED = 'CREATED',
  CAPTURED = 'CAPTURED',
  FAILED = 'FAILED',
  REFUNDED = 'REFUNDED',
}

export enum HmsSyncStatus {
  PENDING = 'PENDING',
  SYNCED = 'SYNCED',
  RETRYING = 'RETRYING',
  DLQ = 'DLQ',
}

export enum FamilyRelationship {
  SELF = 'SELF',
  SPOUSE = 'SPOUSE',
  CHILD = 'CHILD',
  PARENT = 'PARENT',
  OTHER = 'OTHER',
}

export enum ReportKind {
  LAB = 'LAB',
  RADIOLOGY = 'RADIOLOGY',
}
