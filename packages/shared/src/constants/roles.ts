export enum PortalRole {
  PATIENT = 'PATIENT',
  ADMIN = 'ADMIN',
  EDITOR = 'EDITOR',
  FRONT_DESK = 'FRONT_DESK',
}

export enum StaffRole {
  ADMIN = 'ADMIN',
  FINANCE = 'FINANCE',
  FRONT_DESK = 'FRONT_DESK',
  EDITOR = 'EDITOR',
}

export enum StaffPermission {
  PAYMENT_RECONCILE_READ = 'PAYMENT_RECONCILE_READ',
  PAYMENT_RECONCILE_RUN = 'PAYMENT_RECONCILE_RUN',
  PAYMENT_RETRY_SYNC = 'PAYMENT_RETRY_SYNC',
  PAYMENT_REFUND = 'PAYMENT_REFUND',
  PAYMENT_REFUND_APPROVE = 'PAYMENT_REFUND_APPROVE',
  STAFF_MANAGE = 'STAFF_MANAGE',
  BOOKING_DESK_READ = 'BOOKING_DESK_READ',
  CONTENT_EDIT = 'CONTENT_EDIT',
}

export const STAFF_ROLE_PERMISSIONS: Record<StaffRole, StaffPermission[]> = {
  [StaffRole.ADMIN]: [
    StaffPermission.PAYMENT_RECONCILE_READ,
    StaffPermission.PAYMENT_RECONCILE_RUN,
    StaffPermission.PAYMENT_RETRY_SYNC,
    StaffPermission.PAYMENT_REFUND,
    StaffPermission.PAYMENT_REFUND_APPROVE,
    StaffPermission.STAFF_MANAGE,
    StaffPermission.BOOKING_DESK_READ,
    StaffPermission.CONTENT_EDIT,
  ],
  [StaffRole.FINANCE]: [
    StaffPermission.PAYMENT_RECONCILE_READ,
    StaffPermission.PAYMENT_RECONCILE_RUN,
    StaffPermission.PAYMENT_RETRY_SYNC,
    StaffPermission.PAYMENT_REFUND,
    StaffPermission.PAYMENT_REFUND_APPROVE,
  ],
  [StaffRole.FRONT_DESK]: [StaffPermission.BOOKING_DESK_READ],
  [StaffRole.EDITOR]: [StaffPermission.CONTENT_EDIT],
};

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
