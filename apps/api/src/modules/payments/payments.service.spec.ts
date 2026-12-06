import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HmsSyncStatus, PaymentTxStatus } from '@prisma/client';
import { HmsAdapter } from '../hms-adapter/hms-adapter.interface';
import { NotificationsService } from '../notifications/notifications.service';
import { ReportStorageService } from '../portal/report-storage.service';
import { PaymentsService } from './payments.service';

describe('PaymentsService (Razorpay Orders, Webhooks, Write-Back DLQ, Reconciliation)', () => {
  const KEY_SECRET = 'test_rzp_key_secret';
  const WEBHOOK_SECRET = 'test_rzp_webhook_secret';

  const createHarness = (
    invoiceOverrides: Record<string, any> = {},
    hmsFailWriteback = false,
    configOverrides: Record<string, string> = {},
  ) => {
    const txs: any[] = [];
    const webhookEvents = new Map<string, any>();
    const discrepancies: any[] = [];
    const auditLogs: any[] = [];
    const refundApprovals: any[] = [];

    const invoice: any = {
      id: 'inv-1',
      invoiceNumber: 'INV-2026-0001',
      status: 'FINALIZED',
      subtotalInr: 800,
      discountTotalInr: 0,
      taxTotalInr: 0,
      totalAmountInr: 800,
      paidAmountInr: 0,
      balanceAmountInr: 800,
      supportsPartialPayment: true,
      createdAt: '2026-12-01',
      finalizedAt: '2026-12-01',
      items: [],
      payments: [],
      ...invoiceOverrides,
    };

    const prisma: any = {
      paymentTransaction: {
        findUnique: jest.fn(async ({ where }: any) => {
          return (
            txs.find(
              (t) =>
                (where.id && t.id === where.id) ||
                (where.idempotencyKey && t.idempotencyKey === where.idempotencyKey) ||
                (where.razorpayOrderId && t.razorpayOrderId === where.razorpayOrderId) ||
                (where.razorpayPaymentId && t.razorpayPaymentId === where.razorpayPaymentId),
            ) ?? null
          );
        }),
        findFirst: jest.fn(async ({ where }: any) => {
          return (
            txs.find(
              (t) =>
                (!where.hmsInvoiceId || t.hmsInvoiceId === where.hmsInvoiceId) &&
                (!where.status?.in || where.status.in.includes(t.status)) &&
                (!where.openExpiresAt?.gt || (t.openExpiresAt && t.openExpiresAt > where.openExpiresAt.gt)),
            ) ?? null
          );
        }),
        findMany: jest.fn(async ({ where }: any) => {
          if (!where?.status?.in) return txs;
          return txs.filter((t) => where.status.in.includes(t.status));
        }),
        create: jest.fn(async ({ data }: any) => {
          const rec = {
            id: `tx-${txs.length + 1}`,
            refundedAmountPaise: 0,
            hmsRetryCount: 0,
            hmsSyncStatus: HmsSyncStatus.PENDING,
            createdAt: new Date(),
            ...data,
          };
          txs.push(rec);
          return rec;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const rec = txs.find((t) => t.id === where.id);
          if (rec) Object.assign(rec, data);
          return rec;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          let count = 0;
          for (const rec of txs) {
            const matchInv = !where.hmsInvoiceId || rec.hmsInvoiceId === where.hmsInvoiceId;
            const matchStatus = !where.status?.in || where.status.in.includes(rec.status);
            const matchExp =
              !where.openExpiresAt?.lte ||
              (rec.openExpiresAt && new Date(rec.openExpiresAt) <= where.openExpiresAt.lte);
            if (matchInv && matchStatus && matchExp) {
              Object.assign(rec, data);
              count += 1;
            }
          }
          return { count };
        }),
      },
      refundApprovalRequest: {
        create: jest.fn(async ({ data }: any) => {
          const row = { id: `appr-${refundApprovals.length + 1}`, createdAt: new Date(), ...data };
          refundApprovals.push(row);
          return row;
        }),
        findUnique: jest.fn(async ({ where }: any) => refundApprovals.find((r) => r.id === where.id) ?? null),
        update: jest.fn(async ({ where, data }: any) => {
          const row = refundApprovals.find((r) => r.id === where.id);
          if (row) Object.assign(row, data);
          return row;
        }),
        findMany: jest.fn(async () => refundApprovals),
      },
      paymentWebhookEvent: {
        findUnique: jest.fn(async ({ where }: any) => webhookEvents.get(where.eventId) ?? null),
        create: jest.fn(async ({ data }: any) => {
          webhookEvents.set(data.eventId, data);
          return data;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          const ev = webhookEvents.get(where.eventId);
          if (ev) Object.assign(ev, data);
          return { count: ev ? 1 : 0 };
        }),
      },
      paymentReconciliationItem: {
        findFirst: jest.fn(async ({ where }: any) =>
          discrepancies.find(
            (d) =>
              d.hmsInvoiceId === where.hmsInvoiceId &&
              d.discrepancyType === where.discrepancyType &&
              d.status === where.status,
          ) ?? null,
        ),
        create: jest.fn(async ({ data }: any) => {
          const row = { id: `rec-${discrepancies.length + 1}`, ...data };
          discrepancies.push(row);
          return row;
        }),
        findMany: jest.fn(async () => discrepancies),
      },
      portalUser: {
        findUnique: jest.fn().mockResolvedValue({ mobileE164: '+919819901001' }),
      },
      websiteAuditLog: {
        create: jest.fn(async ({ data }: any) => {
          auditLogs.push(data);
          return data;
        }),
      },
    };

    const config = {
      get: jest.fn((key: string, fallback?: string) => {
        if (key in configOverrides) return configOverrides[key];
        if (key === 'RAZORPAY_KEY_ID') return 'rzp_test_sandbox';
        if (key === 'RAZORPAY_KEY_SECRET') return KEY_SECRET;
        if (key === 'RAZORPAY_WEBHOOK_SECRET') return WEBHOOK_SECRET;
        if (key === 'NODE_ENV') return 'test';
        return fallback;
      }),
    } as unknown as ConfigService;

    const notifications = {
      sendBookingEvent: jest.fn().mockResolvedValue(undefined),
    } as unknown as NotificationsService;

    const reportStorage = {
      storeEphemeralPdf: jest.fn().mockResolvedValue({
        signedUrl: 'http://localhost:4100/api/v1/portal/reports/ephemeral/tok',
        expiresInSeconds: 60,
        storageBackend: 'ephemeral-bff',
      }),
    } as unknown as ReportStorageService;

    let failWriteback = hmsFailWriteback;
    const hmsAdapter: HmsAdapter = {
      getDepartments: jest.fn(),
      getDoctors: jest.fn(),
      getSlots: jest.fn(),
      getPatientByMobile: jest.fn(),
      getPatientByUhid: jest.fn(),
      createOrMatchPatient: jest.fn(),
      bookAppointment: jest.fn(),
      rescheduleAppointment: jest.fn(),
      cancelAppointment: jest.fn(),
      getAppointmentsByPatient: jest.fn(),
      getPatientVisits: jest.fn(),
      getPatientPrescriptions: jest.fn(),
      getPatientLabResults: jest.fn(),
      getPatientRadiologyReports: jest.fn(),
      getPatientRadiologyAttachment: jest.fn(),
      getPatientInvoices: jest.fn().mockResolvedValue([invoice]),
      recordInvoicePayment: jest.fn(async (_invId, input) => {
        if (failWriteback) {
          throw new Error('HMS billing service 503 down');
        }
        invoice.payments.push({
          id: 'hms-pay-1',
          receiptNumber: 'REC-HMS-001',
          amountInr: input.amount,
          mode: input.mode,
          transactionRef: input.transactionRef,
          receivedAt: new Date().toISOString(),
        });
        return {
          payment: {
            id: 'hms-pay-1',
            receiptNumber: 'REC-HMS-001',
            amount: input.amount,
            mode: input.mode,
            transactionRef: input.transactionRef,
          },
          invoice: {
            id: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
            status: 'PAID',
            paidAmount: input.amount,
            balanceAmount: invoice.totalAmountInr - input.amount,
          },
        };
      }),
    };

    const service = new PaymentsService(
      prisma,
      config,
      notifications,
      reportStorage,
      hmsAdapter,
    );

    return {
      service,
      txs,
      discrepancies,
      auditLogs,
      notifications,
      hmsAdapter,
      invoice,
      setHmsFail: (v: boolean) => {
        failWriteback = v;
      },
    };
  };

  const signWebhook = (body: Record<string, any>) => {
    const raw = Buffer.from(JSON.stringify(body), 'utf8');
    const sig = crypto.createHmac('sha256', WEBHOOK_SECRET).update(raw).digest('hex');
    return { raw, sig };
  };

  it('rejects tampered client amounts, handles double-click idempotent reuse, and blocks second open order with 409', async () => {
    const { service } = createHarness();

    // Tampered client amount rejected (server reads 80000 paise from HMS)
    await expect(
      service.createOrder({
        portalUserId: 'pu-1',
        patientId: 'pat-1',
        dto: { invoiceId: 'inv-1', paymentType: 'FULL', expectedAmountPaise: 100 },
        idempotencyKey: 'idem-tamper-1',
        meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
      }),
    ).rejects.toThrow(BadRequestException);

    const first = await service.createOrder({
      portalUserId: 'pu-1',
      patientId: 'pat-1',
      dto: { invoiceId: 'inv-1', paymentType: 'FULL' },
      idempotencyKey: 'idem-order-1',
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
    });
    expect(first.amountPaise).toBe(80000);
    expect(first.reused).toBe(false);

    // Double-click with same Idempotency-Key reuses open order
    const doubleClick = await service.createOrder({
      portalUserId: 'pu-1',
      patientId: 'pat-1',
      dto: { invoiceId: 'inv-1', paymentType: 'FULL' },
      idempotencyKey: 'idem-order-1',
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
    });
    expect(doubleClick.razorpayOrderId).toBe(first.razorpayOrderId);
    expect(doubleClick.reused).toBe(true);

    // 422 payload mismatch on same Idempotency-Key
    await expect(
      service.createOrder({
        portalUserId: 'pu-1',
        patientId: 'pat-1',
        dto: { invoiceId: 'inv-1', paymentType: 'PARTIAL', partialAmountPaise: 20000 },
        idempotencyKey: 'idem-order-1',
        meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
      }),
    ).rejects.toThrow(UnprocessableEntityException);

    // Different Idempotency-Key while open order exists -> 409 Conflict
    await expect(
      service.createOrder({
        portalUserId: 'pu-1',
        patientId: 'pat-1',
        dto: { invoiceId: 'inv-1', paymentType: 'FULL' },
        idempotencyKey: 'idem-order-second-attempt',
        meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('supports partial payment and rejects invalid/unsupported partial amounts', async () => {
    const h1 = createHarness();
    const partial = await h1.service.createOrder({
      portalUserId: 'pu-1',
      patientId: 'pat-1',
      dto: { invoiceId: 'inv-1', paymentType: 'PARTIAL', partialAmountPaise: 30000 },
      idempotencyKey: 'idem-partial-1',
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
    });
    expect(partial.amountPaise).toBe(30000);

    const h2 = createHarness({ supportsPartialPayment: false });
    await expect(
      h2.service.createOrder({
        portalUserId: 'pu-1',
        patientId: 'pat-1',
        dto: { invoiceId: 'inv-1', paymentType: 'PARTIAL', partialAmountPaise: 30000 },
        idempotencyKey: 'idem-partial-blocked',
        meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('verifies checkout signature to VERIFYING, rejects bad webhook signatures, deduplicates webhooks, handles out-of-order events, and processes refunds', async () => {
    const { service, txs, hmsAdapter, notifications } = createHarness();
    const order = await service.createOrder({
      portalUserId: 'pu-1',
      patientId: 'pat-1',
      dto: { invoiceId: 'inv-1', paymentType: 'FULL' },
      idempotencyKey: 'idem-flow-1',
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
    });

    // Bad checkout signature -> 401
    await expect(
      service.verifyCheckoutSignature({
        portalUserId: 'pu-1',
        patientId: 'pat-1',
        dto: {
          razorpayOrderId: order.razorpayOrderId,
          razorpayPaymentId: 'pay_test_123',
          razorpaySignature: 'bad-sig',
        },
        meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
      }),
    ).rejects.toThrow(UnauthorizedException);

    // Valid checkout signature moves to VERIFYING only (NOT CAPTURED)
    const validSig = crypto
      .createHmac('sha256', KEY_SECRET)
      .update(`${order.razorpayOrderId}|pay_test_123`)
      .digest('hex');

    const verified = await service.verifyCheckoutSignature({
      portalUserId: 'pu-1',
      patientId: 'pat-1',
      dto: {
        razorpayOrderId: order.razorpayOrderId,
        razorpayPaymentId: 'pay_test_123',
        razorpaySignature: validSig,
      },
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
    });
    expect(verified.status).toBe(PaymentTxStatus.VERIFYING);
    expect(verified.awaitingWebhookConfirmation).toBe(true);

    // Bad webhook signature -> 401
    await expect(
      service.handleWebhook({
        rawBody: Buffer.from('{}'),
        signatureHeader: 'wrong-sig',
        eventIdHeader: 'evt_bad',
        payload: { event: 'payment.captured' },
        meta: { ipAddress: '1.2.3.4', userAgent: 'rzp' },
      }),
    ).rejects.toThrow(UnauthorizedException);

    // Unknown event safely ignored
    const unknownPayload = { event: 'settlement.processed', payload: {} };
    const unk = signWebhook(unknownPayload);
    const unkRes = await service.handleWebhook({
      rawBody: unk.raw,
      signatureHeader: unk.sig,
      eventIdHeader: 'evt_unknown_1',
      payload: unknownPayload,
      meta: { ipAddress: '1.2.3.4', userAgent: 'rzp' },
    });
    expect(unkRes.ignored).toBe(true);

    // Out-of-order: payment.captured arrives FIRST
    const capPayload = {
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_test_123', order_id: order.razorpayOrderId } } },
    };
    const cap = signWebhook(capPayload);
    await service.handleWebhook({
      rawBody: cap.raw,
      signatureHeader: cap.sig,
      eventIdHeader: 'evt_cap_1',
      payload: capPayload,
      meta: { ipAddress: '1.2.3.4', userAgent: 'rzp' },
    });
    expect(txs[0].status).toBe(PaymentTxStatus.CAPTURED);
    expect(hmsAdapter.recordInvoicePayment).toHaveBeenCalledTimes(1);
    expect(notifications.sendBookingEvent).toHaveBeenCalledTimes(1);

    // Replayed identical webhook eventId deduplicated cleanly
    const replayRes = await service.handleWebhook({
      rawBody: cap.raw,
      signatureHeader: cap.sig,
      eventIdHeader: 'evt_cap_1',
      payload: capPayload,
      meta: { ipAddress: '1.2.3.4', userAgent: 'rzp' },
    });
    expect(replayRes.duplicate).toBe(true);
    expect(hmsAdapter.recordInvoicePayment).toHaveBeenCalledTimes(1);

    // Late out-of-order payment.authorized does NOT downgrade CAPTURED
    const authPayload = {
      event: 'payment.authorized',
      payload: { payment: { entity: { id: 'pay_test_123', order_id: order.razorpayOrderId } } },
    };
    const auth = signWebhook(authPayload);
    await service.handleWebhook({
      rawBody: auth.raw,
      signatureHeader: auth.sig,
      eventIdHeader: 'evt_auth_late',
      payload: authPayload,
      meta: { ipAddress: '1.2.3.4', userAgent: 'rzp' },
    });
    expect(txs[0].status).toBe(PaymentTxStatus.CAPTURED);

    // Partial refund then full refund
    await service.requestRefund({
      txId: txs[0].id,
      dto: { amountPaise: 25000, reason: 'Partial test adjustment' },
      actorId: 'staff-1',
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
    });
    expect(txs[0].status).toBe(PaymentTxStatus.PARTIALLY_REFUNDED);

    await service.requestRefund({
      txId: txs[0].id,
      dto: { reason: 'Full refund remaining' },
      actorId: 'staff-1',
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
    });
    expect(txs[0].status).toBe(PaymentTxStatus.REFUNDED);
  });

  it('handles HMS outage during write-back, retries to recovery, escalates DLQ with alert metric, and flags reconciliation mismatches', async () => {
    const { service, txs, discrepancies, auditLogs, setHmsFail, invoice } = createHarness({}, true);

    const order = await service.createOrder({
      portalUserId: 'pu-1',
      patientId: 'pat-1',
      dto: { invoiceId: 'inv-1', paymentType: 'FULL' },
      idempotencyKey: 'idem-dlq-1',
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
    });

    const capPayload = {
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_dlq_1', order_id: order.razorpayOrderId } } },
    };
    const cap = signWebhook(capPayload);
    await service.handleWebhook({
      rawBody: cap.raw,
      signatureHeader: cap.sig,
      eventIdHeader: 'evt_dlq_cap',
      payload: capPayload,
      meta: { ipAddress: '1.2.3.4', userAgent: 'rzp' },
    });

    // HMS was down, so retry count incremented & sync is RETRYING
    expect(txs[0].hmsSyncStatus).toBe(HmsSyncStatus.RETRYING);

    // Reconciliation detects CAPTURED_NOT_IN_HMS discrepancy!
    const recon = await service.runReconciliation();
    expect(recon.discrepanciesFound).toBeGreaterThanOrEqual(1);
    expect(discrepancies.some((d) => d.discrepancyType === 'CAPTURED_NOT_IN_HMS')).toBe(true);

    // Simulate exhausted attempts -> DLQ escalation + alert metric increment
    const beforeDlq = PaymentsService.dlqAlertCount;
    await service.escalateToDlq(txs[0].id, 'HMS 503 exhausted retries');
    expect(txs[0].hmsSyncStatus).toBe(HmsSyncStatus.DLQ);
    expect(PaymentsService.dlqAlertCount).toBe(beforeDlq + 1);
    expect(auditLogs.some((a) => a.action === 'PAYMENT_HMS_SYNC_DLQ')).toBe(true);

    // HMS recovers -> retry succeeds cleanly with stable Idempotency-Key
    setHmsFail(false);
    await service.executeHmsWriteback(txs[0].id);
    expect(txs[0].hmsSyncStatus).toBe(HmsSyncStatus.SYNCED);
    expect(invoice.payments.some((p: any) => p.transactionRef === 'pay_dlq_1')).toBe(true);
  });

  it('blocks rzp_live_* keys on startup unless ALLOW_LIVE_PAYMENTS=true and NODE_ENV=production', () => {
    const devWithLive = createHarness({}, false, {
      RAZORPAY_KEY_ID: 'rzp_live_blocked',
      ALLOW_LIVE_PAYMENTS: 'true',
      NODE_ENV: 'development',
    });
    expect(() => devWithLive.service.assertLiveKeyStartupGuard()).toThrow('rzp_live_*');

    const prodNoFlag = createHarness({}, false, {
      RAZORPAY_KEY_ID: 'rzp_live_blocked',
      ALLOW_LIVE_PAYMENTS: 'false',
      NODE_ENV: 'production',
    });
    expect(() => prodNoFlag.service.assertLiveKeyStartupGuard()).toThrow('rzp_live_*');

    const prodAllowed = createHarness({}, false, {
      RAZORPAY_KEY_ID: 'rzp_live_allowed',
      ALLOW_LIVE_PAYMENTS: 'true',
      NODE_ENV: 'production',
    });
    expect(() => prodAllowed.service.assertLiveKeyStartupGuard()).not.toThrow();
  });

  it('supports dual webhook secret rotation and late capture after order expiry / closed browser', async () => {
    const prevSecret = 'old_rotated_webhook_secret';
    const { service, txs, invoice } = createHarness({}, false, {
      RAZORPAY_WEBHOOK_SECRET_PREVIOUS: prevSecret,
    });

    const first = await service.createOrder({
      portalUserId: 'pu-1',
      patientId: 'pat-1',
      dto: { invoiceId: 'inv-1', paymentType: 'FULL' },
      idempotencyKey: 'idem-exp-1',
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
    });

    // Simulate open order expiring cleanly before user finishes in browser
    txs[0].openExpiresAt = new Date(Date.now() - 60_000);

    // Creating a second order succeeds because expired open order is released
    const second = await service.createOrder({
      portalUserId: 'pu-1',
      patientId: 'pat-1',
      dto: { invoiceId: 'inv-1', paymentType: 'FULL' },
      idempotencyKey: 'idem-exp-2',
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
    });
    expect(txs[0].status).toBe(PaymentTxStatus.FAILED);
    expect(second.razorpayOrderId).not.toBe(first.razorpayOrderId);

    // Closed browser: payment.captured arrives later signed with the PREVIOUS rotated webhook secret
    const latePayload = {
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_late_closed_1', order_id: first.razorpayOrderId } } },
    };
    const raw = Buffer.from(JSON.stringify(latePayload), 'utf8');
    const prevSig = crypto.createHmac('sha256', prevSecret).update(raw).digest('hex');

    await service.handleWebhook({
      rawBody: raw,
      signatureHeader: prevSig,
      eventIdHeader: 'evt_late_rotated_1',
      payload: latePayload,
      meta: { ipAddress: '1.2.3.4', userAgent: 'rzp' },
    });

    // Late webhook still captures transaction and syncs payment to HMS!
    expect(txs[0].status).toBe(PaymentTxStatus.CAPTURED);
    expect(txs[0].hmsSyncStatus).toBe(HmsSyncStatus.SYNCED);
    expect(invoice.payments.some((p: any) => p.transactionRef === 'pay_late_closed_1')).toBe(true);
  });

  it('requires maker-checker dual approval above configured refund threshold and blocks self-approval', async () => {
    const { service, txs } = createHarness(
      { totalAmountInr: 2000, balanceAmountInr: 2000 },
      false,
      { REFUND_DUAL_CONTROL_THRESHOLD_PAISE: '100000' },
    );

    const order = await service.createOrder({
      portalUserId: 'pu-1',
      patientId: 'pat-1',
      dto: { invoiceId: 'inv-1', paymentType: 'FULL' },
      idempotencyKey: 'idem-mc-1',
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
    });

    const capPayload = {
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_mc_1', order_id: order.razorpayOrderId } } },
    };
    const cap = signWebhook(capPayload);
    await service.handleWebhook({
      rawBody: cap.raw,
      signatureHeader: cap.sig,
      eventIdHeader: 'evt_mc_1',
      payload: capPayload,
      meta: { ipAddress: '1.2.3.4', userAgent: 'rzp' },
    });

    // INR 1,500 (150,000 paise >= 100,000) triggers PENDING_APPROVAL
    const pending: any = await service.requestRefund({
      txId: txs[0].id,
      dto: { amountPaise: 150000, reason: 'Duplicate charge over threshold' },
      actorId: 'finance-maker-1',
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
    });
    expect(pending.approvalRequired).toBe(true);
    expect(pending.status).toBe('PENDING_APPROVAL');
    expect(txs[0].status).toBe(PaymentTxStatus.CAPTURED);

    // Same maker CANNOT approve own refund request
    await expect(
      service.decideRefundApproval({
        approvalId: pending.approvalRequestId,
        approve: true,
        approverStaffId: 'finance-maker-1',
        meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Second Finance/Admin approver executes refund cleanly
    const decided: any = await service.decideRefundApproval({
      approvalId: pending.approvalRequestId,
      approve: true,
      approverStaffId: 'finance-checker-2',
      meta: { ipAddress: '127.0.0.1', userAgent: 'jest' },
    });
    expect(decided.approval.status).toBe('EXECUTED');
    expect(txs[0].status).toBe(PaymentTxStatus.PARTIALLY_REFUNDED);
    expect(txs[0].refundedAmountPaise).toBe(150000);
  });
});
