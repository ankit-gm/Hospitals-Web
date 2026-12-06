-- CreateEnum
CREATE TYPE "PortalRole" AS ENUM ('PATIENT', 'ADMIN', 'EDITOR', 'FRONT_DESK');

-- CreateEnum
CREATE TYPE "OtpPurpose" AS ENUM ('LOGIN', 'BOOKING_VERIFY', 'PRIVACY_REQUEST');

-- CreateEnum
CREATE TYPE "SlotLockStatus" AS ENUM ('LOCKED', 'CONSUMED', 'RELEASED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "BookingIntentStatus" AS ENUM ('INITIATED', 'PENDING_PAYMENT', 'CONFIRMED', 'SYNC_QUEUED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PaymentTxStatus" AS ENUM ('CREATED', 'CAPTURED', 'FAILED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "HmsSyncStatus" AS ENUM ('PENDING', 'SYNCED', 'RETRYING', 'DLQ');

-- CreateEnum
CREATE TYPE "EnquiryType" AS ENUM ('GENERAL', 'CALLBACK', 'PACKAGE', 'CORPORATE', 'CAREER');

-- CreateEnum
CREATE TYPE "EnquiryStatus" AS ENUM ('NEW', 'IN_PROGRESS', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "FeedbackStatus" AS ENUM ('SUBMITTED', 'REVIEWED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "DpdpPurpose" AS ENUM ('APPOINTMENT_BOOKING', 'PORTAL_ACCESS', 'ENQUIRY', 'FEEDBACK', 'MARKETING');

-- CreateEnum
CREATE TYPE "PrivacyRequestType" AS ENUM ('EXPORT', 'DELETION');

-- CreateEnum
CREATE TYPE "PrivacyRequestStatus" AS ENUM ('REQUESTED', 'VERIFYING', 'IN_PROGRESS', 'COMPLETED', 'REJECTED');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('SMS', 'WHATSAPP', 'EMAIL');

-- CreateEnum
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('QUEUED', 'SENT', 'DELIVERED', 'FAILED');

-- CreateTable
CREATE TABLE "portal_users" (
    "id" TEXT NOT NULL,
    "mobileE164" TEXT NOT NULL,
    "preferredLocale" TEXT NOT NULL DEFAULT 'en',
    "role" "PortalRole" NOT NULL DEFAULT 'PATIENT',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "portal_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patient_links" (
    "id" TEXT NOT NULL,
    "portalUserId" TEXT NOT NULL,
    "hmsPatientId" TEXT NOT NULL,
    "hmsUhid" TEXT NOT NULL,
    "abhaId" TEXT,
    "displayName" TEXT NOT NULL,
    "relationship" TEXT NOT NULL DEFAULT 'SELF',
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "patient_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "otp_challenges" (
    "id" TEXT NOT NULL,
    "mobileE164" TEXT NOT NULL,
    "otpHash" TEXT NOT NULL,
    "purpose" "OtpPurpose" NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lockedUntil" TIMESTAMP(3),
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_challenges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal_sessions" (
    "id" TEXT NOT NULL,
    "portalUserId" TEXT NOT NULL,
    "tokenFamilyId" TEXT NOT NULL,
    "refreshTokenHash" TEXT NOT NULL,
    "ipAddress" TEXT NOT NULL,
    "userAgent" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "slot_locks" (
    "id" TEXT NOT NULL,
    "lockToken" TEXT NOT NULL,
    "hmsDoctorId" TEXT NOT NULL,
    "hmsBranchId" TEXT NOT NULL,
    "slotDate" DATE NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "holderKey" TEXT NOT NULL,
    "status" "SlotLockStatus" NOT NULL DEFAULT 'LOCKED',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "slot_locks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_intents" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "portalUserId" TEXT,
    "slotLockId" TEXT,
    "hmsPatientId" TEXT NOT NULL,
    "hmsDoctorId" TEXT NOT NULL,
    "hmsDepartmentId" TEXT NOT NULL,
    "hmsBranchId" TEXT NOT NULL,
    "appointmentDate" DATE NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "payAtBooking" BOOLEAN NOT NULL DEFAULT false,
    "hmsAppointmentId" TEXT,
    "hmsAppointmentNumber" TEXT,
    "status" "BookingIntentStatus" NOT NULL DEFAULT 'INITIATED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "booking_intents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_transactions" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "bookingIntentId" TEXT,
    "hmsPatientId" TEXT NOT NULL,
    "hmsInvoiceId" TEXT,
    "razorpayOrderId" TEXT NOT NULL,
    "razorpayPaymentId" TEXT,
    "amountPaise" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "PaymentTxStatus" NOT NULL DEFAULT 'CREATED',
    "hmsSyncStatus" "HmsSyncStatus" NOT NULL DEFAULT 'PENDING',
    "hmsRetryCount" INTEGER NOT NULL DEFAULT 0,
    "syncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enquiries" (
    "id" TEXT NOT NULL,
    "referenceNo" TEXT NOT NULL,
    "type" "EnquiryType" NOT NULL,
    "name" TEXT NOT NULL,
    "mobileE164" TEXT NOT NULL,
    "email" TEXT,
    "departmentSlug" TEXT,
    "message" TEXT NOT NULL,
    "dpdpConsent" BOOLEAN NOT NULL,
    "consentVersion" TEXT NOT NULL,
    "status" "EnquiryStatus" NOT NULL DEFAULT 'NEW',
    "assignedStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "enquiries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feedbacks" (
    "id" TEXT NOT NULL,
    "portalUserId" TEXT,
    "hmsDoctorId" TEXT,
    "departmentSlug" TEXT,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "dpdpConsent" BOOLEAN NOT NULL,
    "status" "FeedbackStatus" NOT NULL DEFAULT 'SUBMITTED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feedbacks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_records" (
    "id" TEXT NOT NULL,
    "portalUserId" TEXT,
    "subjectHash" TEXT NOT NULL,
    "purpose" "DpdpPurpose" NOT NULL,
    "policyVersion" TEXT NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "ipAddress" TEXT NOT NULL,
    "userAgent" TEXT NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),

    CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "data_privacy_requests" (
    "id" TEXT NOT NULL,
    "portalUserId" TEXT NOT NULL,
    "requestType" "PrivacyRequestType" NOT NULL,
    "status" "PrivacyRequestStatus" NOT NULL DEFAULT 'REQUESTED',
    "notes" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "data_privacy_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_audit_logs" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorType" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "ipAddress" TEXT NOT NULL,
    "userAgent" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "website_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_logs" (
    "id" TEXT NOT NULL,
    "bookingIntentId" TEXT,
    "channel" "NotificationChannel" NOT NULL,
    "templateKey" TEXT NOT NULL,
    "recipientMasked" TEXT NOT NULL,
    "status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "providerMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cms_sync_cache" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "cmsId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "etag" TEXT NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cms_sync_cache_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "portal_users_mobileE164_key" ON "portal_users"("mobileE164");

-- CreateIndex
CREATE INDEX "patient_links_hmsUhid_idx" ON "patient_links"("hmsUhid");

-- CreateIndex
CREATE INDEX "patient_links_abhaId_idx" ON "patient_links"("abhaId");

-- CreateIndex
CREATE UNIQUE INDEX "patient_links_portalUserId_hmsPatientId_key" ON "patient_links"("portalUserId", "hmsPatientId");

-- CreateIndex
CREATE INDEX "otp_challenges_mobileE164_purpose_createdAt_idx" ON "otp_challenges"("mobileE164", "purpose", "createdAt");

-- CreateIndex
CREATE INDEX "portal_sessions_portalUserId_idx" ON "portal_sessions"("portalUserId");

-- CreateIndex
CREATE INDEX "portal_sessions_tokenFamilyId_idx" ON "portal_sessions"("tokenFamilyId");

-- CreateIndex
CREATE UNIQUE INDEX "slot_locks_lockToken_key" ON "slot_locks"("lockToken");

-- CreateIndex
CREATE INDEX "slot_locks_hmsDoctorId_slotDate_startTime_status_idx" ON "slot_locks"("hmsDoctorId", "slotDate", "startTime", "status");

-- CreateIndex
CREATE INDEX "slot_locks_expiresAt_idx" ON "slot_locks"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "booking_intents_idempotencyKey_key" ON "booking_intents"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "booking_intents_slotLockId_key" ON "booking_intents"("slotLockId");

-- CreateIndex
CREATE INDEX "booking_intents_hmsPatientId_idx" ON "booking_intents"("hmsPatientId");

-- CreateIndex
CREATE INDEX "booking_intents_hmsDoctorId_appointmentDate_idx" ON "booking_intents"("hmsDoctorId", "appointmentDate");

-- CreateIndex
CREATE UNIQUE INDEX "payment_transactions_idempotencyKey_key" ON "payment_transactions"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "payment_transactions_bookingIntentId_key" ON "payment_transactions"("bookingIntentId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_transactions_razorpayOrderId_key" ON "payment_transactions"("razorpayOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_transactions_razorpayPaymentId_key" ON "payment_transactions"("razorpayPaymentId");

-- CreateIndex
CREATE INDEX "payment_transactions_hmsInvoiceId_idx" ON "payment_transactions"("hmsInvoiceId");

-- CreateIndex
CREATE INDEX "payment_transactions_hmsSyncStatus_idx" ON "payment_transactions"("hmsSyncStatus");

-- CreateIndex
CREATE UNIQUE INDEX "enquiries_referenceNo_key" ON "enquiries"("referenceNo");

-- CreateIndex
CREATE INDEX "enquiries_status_createdAt_idx" ON "enquiries"("status", "createdAt");

-- CreateIndex
CREATE INDEX "feedbacks_status_createdAt_idx" ON "feedbacks"("status", "createdAt");

-- CreateIndex
CREATE INDEX "consent_records_subjectHash_purpose_idx" ON "consent_records"("subjectHash", "purpose");

-- CreateIndex
CREATE INDEX "data_privacy_requests_status_requestedAt_idx" ON "data_privacy_requests"("status", "requestedAt");

-- CreateIndex
CREATE INDEX "website_audit_logs_actorId_createdAt_idx" ON "website_audit_logs"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "website_audit_logs_action_createdAt_idx" ON "website_audit_logs"("action", "createdAt");

-- CreateIndex
CREATE INDEX "notification_logs_bookingIntentId_idx" ON "notification_logs"("bookingIntentId");

-- CreateIndex
CREATE INDEX "cms_sync_cache_entityType_slug_locale_idx" ON "cms_sync_cache"("entityType", "slug", "locale");

-- CreateIndex
CREATE UNIQUE INDEX "cms_sync_cache_entityType_cmsId_locale_key" ON "cms_sync_cache"("entityType", "cmsId", "locale");

-- AddForeignKey
ALTER TABLE "patient_links" ADD CONSTRAINT "patient_links_portalUserId_fkey" FOREIGN KEY ("portalUserId") REFERENCES "portal_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_sessions" ADD CONSTRAINT "portal_sessions_portalUserId_fkey" FOREIGN KEY ("portalUserId") REFERENCES "portal_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_intents" ADD CONSTRAINT "booking_intents_portalUserId_fkey" FOREIGN KEY ("portalUserId") REFERENCES "portal_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_intents" ADD CONSTRAINT "booking_intents_slotLockId_fkey" FOREIGN KEY ("slotLockId") REFERENCES "slot_locks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_bookingIntentId_fkey" FOREIGN KEY ("bookingIntentId") REFERENCES "booking_intents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feedbacks" ADD CONSTRAINT "feedbacks_portalUserId_fkey" FOREIGN KEY ("portalUserId") REFERENCES "portal_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_records" ADD CONSTRAINT "consent_records_portalUserId_fkey" FOREIGN KEY ("portalUserId") REFERENCES "portal_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "data_privacy_requests" ADD CONSTRAINT "data_privacy_requests_portalUserId_fkey" FOREIGN KEY ("portalUserId") REFERENCES "portal_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_logs" ADD CONSTRAINT "notification_logs_bookingIntentId_fkey" FOREIGN KEY ("bookingIntentId") REFERENCES "booking_intents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
