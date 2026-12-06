-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PaymentTxStatus" ADD VALUE 'AUTHORIZED';
ALTER TYPE "PaymentTxStatus" ADD VALUE 'VERIFYING';
ALTER TYPE "PaymentTxStatus" ADD VALUE 'PARTIALLY_REFUNDED';

-- AlterTable
ALTER TABLE "payment_transactions" ADD COLUMN     "failureReason" TEXT,
ADD COLUMN     "hmsInvoiceNumber" TEXT,
ADD COLUMN     "hmsPaymentId" TEXT,
ADD COLUMN     "hmsReceiptNumber" TEXT,
ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "openExpiresAt" TIMESTAMP(3),
ADD COLUMN     "portalUserId" TEXT,
ADD COLUMN     "refundedAmountPaise" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "webhookState" TEXT NOT NULL DEFAULT 'NONE';

-- CreateTable
CREATE TABLE "payment_webhook_events" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "razorpayOrderId" TEXT,
    "razorpayPaymentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "payload" JSONB NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "payment_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_reconciliation_items" (
    "id" TEXT NOT NULL,
    "paymentTxId" TEXT,
    "hmsInvoiceId" TEXT NOT NULL,
    "hmsPatientId" TEXT NOT NULL,
    "razorpayPaymentId" TEXT,
    "discrepancyType" TEXT NOT NULL,
    "razorpayAmountPaise" INTEGER NOT NULL,
    "hmsPaidPaise" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "payment_reconciliation_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_webhook_events_eventId_key" ON "payment_webhook_events"("eventId");

-- CreateIndex
CREATE INDEX "payment_webhook_events_eventType_receivedAt_idx" ON "payment_webhook_events"("eventType", "receivedAt");

-- CreateIndex
CREATE INDEX "payment_reconciliation_items_status_detectedAt_idx" ON "payment_reconciliation_items"("status", "detectedAt");

-- CreateIndex
CREATE INDEX "payment_reconciliation_items_hmsInvoiceId_idx" ON "payment_reconciliation_items"("hmsInvoiceId");

-- CreateIndex
CREATE INDEX "payment_transactions_hmsPatientId_idx" ON "payment_transactions"("hmsPatientId");

-- CreateIndex
CREATE INDEX "payment_transactions_status_openExpiresAt_idx" ON "payment_transactions"("status", "openExpiresAt");
