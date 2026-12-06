import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HmsSyncStatus, PaymentTxStatus } from '@prisma/client';
import { Queue, Worker, type Job } from 'bullmq';
import {
  CreatePaymentOrderInput,
  RefundPaymentInput,
  VerifyPaymentCheckoutInput,
} from '@hospital-website/shared';
import { PrismaService } from '../../prisma/prisma.service';
import {
  HMS_ADAPTER_TOKEN,
  HmsAdapter,
  HmsInvoiceSummary,
} from '../hms-adapter/hms-adapter.interface';
import { NotificationsService } from '../notifications/notifications.service';
import { buildEphemeralReportPdf } from '../portal/pdf-builder';
import { ReportStorageService } from '../portal/report-storage.service';

export const HMS_WRITEBACK_QUEUE = 'hms-payment-writeback';
export const HMS_WRITEBACK_DLQ = 'hms-payment-dlq';
export const RAZORPAY_WEBHOOK_QUEUE = 'razorpay-webhooks';

export interface HmsWritebackJobData {
  paymentTransactionId: string;
}

export interface WebhookJobData {
  eventId: string;
  eventType: string;
  payload: Record<string, any>;
}

@Injectable()
export class PaymentsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaymentsService.name);
  private writebackQueue: Queue<HmsWritebackJobData> | null = null;
  private dlqQueue: Queue<HmsWritebackJobData & { error: string }> | null = null;
  private webhookQueue: Queue<WebhookJobData> | null = null;
  private writebackWorker: Worker<HmsWritebackJobData> | null = null;
  private webhookWorker: Worker<WebhookJobData> | null = null;
  private reconcileTimer: NodeJS.Timeout | null = null;

  public static dlqAlertCount = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly notifications: NotificationsService,
    private readonly reportStorage: ReportStorageService,
    @Inject(HMS_ADAPTER_TOKEN) private readonly hmsAdapter: HmsAdapter,
  ) {}

  private get razorpayKeyId(): string {
    return this.configService.get<string>('RAZORPAY_KEY_ID', 'rzp_test_sandbox');
  }

  private get razorpayKeySecret(): string {
    return this.configService.get<string>('RAZORPAY_KEY_SECRET', 'rzp_test_secret_change_in_prod');
  }

  private get razorpayWebhookSecrets(): string[] {
    const primary = this.configService.get<string>(
      'RAZORPAY_WEBHOOK_SECRET',
      'rzp_webhook_secret_change_in_prod',
    );
    const previous = this.configService.get<string>('RAZORPAY_WEBHOOK_SECRET_PREVIOUS', '');
    return [primary, ...previous.split(',')]
      .map((s) => s.trim())
      .filter(Boolean);
  }

  private get dualControlThresholdPaise(): number {
    return Number(
      this.configService.get<string>('REFUND_DUAL_CONTROL_THRESHOLD_PAISE', '100000'),
    );
  }

  assertLiveKeyStartupGuard(): void {
    const keyId = this.razorpayKeyId;
    const nodeEnv = this.configService.get<string>('NODE_ENV', process.env.NODE_ENV || 'development');
    const allowLive = this.configService.get<string>('ALLOW_LIVE_PAYMENTS', 'false') === 'true';
    if (keyId.startsWith('rzp_live_') && !(allowLive && nodeEnv === 'production')) {
      throw new Error(
        'Startup blocked: rzp_live_* keys are forbidden unless ALLOW_LIVE_PAYMENTS=true and NODE_ENV=production',
      );
    }
  }

  async onModuleInit(): Promise<void> {
    this.assertLiveKeyStartupGuard();
    if (process.env.SKIP_DB_CONNECT === 'true') {
      return;
    }
    const redisUrl = this.configService.get<string>('REDIS_URL', 'redis://127.0.0.1:6379');
    const parsed = new URL(redisUrl);
    const connection = {
      host: parsed.hostname,
      port: Number(parsed.port || 6379),
      ...(parsed.password ? { password: parsed.password } : {}),
    };

    try {
      this.writebackQueue = new Queue<HmsWritebackJobData>(HMS_WRITEBACK_QUEUE, { connection });
      this.dlqQueue = new Queue<HmsWritebackJobData & { error: string }>(HMS_WRITEBACK_DLQ, {
        connection,
      });
      this.webhookQueue = new Queue<WebhookJobData>(RAZORPAY_WEBHOOK_QUEUE, { connection });

      this.writebackWorker = new Worker<HmsWritebackJobData>(
        HMS_WRITEBACK_QUEUE,
        async (job) => this.executeHmsWriteback(job.data.paymentTransactionId),
        { connection },
      );

      this.writebackWorker.on('failed', (job, err) => {
        if (!job) return;
        const maxAttempts = job.opts.attempts ?? 5;
        if (job.attemptsMade >= maxAttempts) {
          void this.escalateToDlq(job.data.paymentTransactionId, err.message);
        }
      });

      this.webhookWorker = new Worker<WebhookJobData>(
        RAZORPAY_WEBHOOK_QUEUE,
        async (job) => this.processWebhookEvent(job.data),
        { connection },
      );

      if (this.configService.get<string>('ENABLE_PAYMENT_RECONCILER', 'true') !== 'false') {
        this.reconcileTimer = setInterval(() => {
          void this.runReconciliation().catch((err) => {
            this.logger.warn(`Payment reconciliation run warning: ${(err as Error).message}`);
          });
        }, 30 * 60 * 1000);
        this.reconcileTimer.unref?.();
      }
    } catch (err) {
      this.logger.warn(`Payment queues initialization warning: ${(err as Error).message}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.reconcileTimer) {
      clearInterval(this.reconcileTimer);
      this.reconcileTimer = null;
    }
    await this.writebackWorker?.close().catch(() => undefined);
    await this.webhookWorker?.close().catch(() => undefined);
    await this.writebackQueue?.close().catch(() => undefined);
    await this.dlqQueue?.close().catch(() => undefined);
    await this.webhookQueue?.close().catch(() => undefined);
  }

  private assertTestModeOnly() {
    const keyId = this.razorpayKeyId;
    const nodeEnv = this.configService.get<string>('NODE_ENV', process.env.NODE_ENV || 'development');
    const allowLive = this.configService.get<string>('ALLOW_LIVE_PAYMENTS', 'false') === 'true';
    if (keyId.startsWith('rzp_live_') && !(allowLive && nodeEnv === 'production')) {
      throw new ForbiddenException(
        'Live Razorpay keys are blocked unless ALLOW_LIVE_PAYMENTS=true and NODE_ENV=production',
      );
    }
  }

  private async createGatewayOrder(params: {
    amountPaise: number;
    receipt: string;
    notes: Record<string, string>;
  }): Promise<{ razorpayOrderId: string; mode: 'razorpay-test' | 'sandbox' }> {
    this.assertTestModeOnly();
    const keyId = this.razorpayKeyId;
    const secret = this.razorpayKeySecret;
    const nodeEnv = this.configService.get<string>('NODE_ENV', process.env.NODE_ENV || 'development');

    if (keyId === 'rzp_test_sandbox') {
      if (nodeEnv === 'production') {
        throw new ServiceUnavailableException('Real Razorpay test/live keys required in production');
      }
      return {
        razorpayOrderId: `order_test_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
        mode: 'sandbox',
      };
    }

    const auth = Buffer.from(`${keyId}:${secret}`).toString('base64');
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: params.amountPaise,
        currency: 'INR',
        receipt: params.receipt.slice(0, 40),
        notes: params.notes,
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      throw new ServiceUnavailableException(`Razorpay order API HTTP ${res.status}`);
    }
    const json = (await res.json()) as { id?: string };
    if (!json.id) {
      throw new ServiceUnavailableException('Razorpay did not return an order id');
    }
    return { razorpayOrderId: json.id, mode: 'razorpay-test' };
  }

  async listPatientTransactions(patientId: string) {
    return this.prisma.paymentTransaction.findMany({
      where: { hmsPatientId: patientId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        hmsInvoiceId: true,
        hmsInvoiceNumber: true,
        razorpayOrderId: true,
        razorpayPaymentId: true,
        amountPaise: true,
        refundedAmountPaise: true,
        currency: true,
        status: true,
        hmsSyncStatus: true,
        hmsReceiptNumber: true,
        failureReason: true,
        openExpiresAt: true,
        createdAt: true,
      },
    });
  }

  async createOrder(params: {
    portalUserId: string;
    patientId: string;
    dto: CreatePaymentOrderInput;
    idempotencyKey: string | undefined;
    meta: { ipAddress: string; userAgent: string };
  }) {
    if (!params.idempotencyKey?.trim()) {
      throw new BadRequestException('Idempotency-Key header is required');
    }
    const cleanKey = params.idempotencyKey.trim();

    // 1. Read authoritative invoice directly from HMS (never trust client amounts)
    const invoices = await this.hmsAdapter.getPatientInvoices(params.patientId);
    const invoice: HmsInvoiceSummary | undefined = invoices.find((i) => i.id === params.dto.invoiceId);
    if (!invoice) {
      throw new NotFoundException('Invoice not found for linked patient');
    }
    if (invoice.status === 'CANCELLED' || invoice.status === 'REFUNDED' || invoice.status === 'PAID') {
      throw new BadRequestException(`Invoice cannot be paid in ${invoice.status} status`);
    }

    const balancePaise = Math.round(Number(invoice.balanceAmountInr) * 100);
    if (balancePaise <= 0) {
      throw new BadRequestException('Invoice has zero outstanding balance');
    }

    let chargePaise = balancePaise;
    if (params.dto.paymentType === 'PARTIAL') {
      if (invoice.supportsPartialPayment === false) {
        throw new BadRequestException('Partial payment is disabled for this invoice');
      }
      const requested = params.dto.partialAmountPaise;
      if (!requested || requested <= 0 || requested > balancePaise) {
        throw new BadRequestException(
          `Partial amount must be between 1 and ${balancePaise} paise`,
        );
      }
      chargePaise = requested;
    } else if (
      params.dto.expectedAmountPaise !== undefined &&
      params.dto.expectedAmountPaise !== balancePaise
    ) {
      throw new BadRequestException('Submitted amount does not match HMS invoice balance');
    }

    // 2. Idempotent replay or 422 payload mismatch check
    const existingByKey = await this.prisma.paymentTransaction.findUnique({
      where: { idempotencyKey: cleanKey },
    });
    if (existingByKey) {
      const sameRequest =
        existingByKey.hmsPatientId === params.patientId &&
        existingByKey.hmsInvoiceId === invoice.id &&
        existingByKey.amountPaise === chargePaise;
      if (!sameRequest) {
        throw new UnprocessableEntityException(
          'Idempotency-Key already used with different invoice or amount',
        );
      }
      return {
        transactionId: existingByKey.id,
        razorpayOrderId: existingByKey.razorpayOrderId,
        razorpayKeyId: this.razorpayKeyId,
        amountPaise: existingByKey.amountPaise,
        currency: existingByKey.currency,
        invoiceId: existingByKey.hmsInvoiceId,
        invoiceNumber: existingByKey.hmsInvoiceNumber,
        status: existingByKey.status,
        reused: true,
      };
    }

    // 3. Release expired open orders, then block any duplicate open unexpired order
    const now = new Date();
    await this.releaseExpiredOpenOrders(now, invoice.id);
    const openOrder = await this.prisma.paymentTransaction.findFirst({
      where: {
        hmsInvoiceId: invoice.id,
        status: { in: [PaymentTxStatus.CREATED, PaymentTxStatus.AUTHORIZED, PaymentTxStatus.VERIFYING] },
        openExpiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (openOrder) {
      throw new ConflictException({
        message: 'An open unexpired payment order already exists for this invoice',
        code: 'OPEN_ORDER_EXISTS',
        razorpayOrderId: openOrder.razorpayOrderId,
      });
    }

    const gw = await this.createGatewayOrder({
      amountPaise: chargePaise,
      receipt: invoice.invoiceNumber,
      notes: {
        hmsInvoiceId: invoice.id,
        hmsPatientId: params.patientId,
      },
    });

    const openExpiresAt = new Date(now.getTime() + 20 * 60 * 1000);
    const created = await this.prisma.paymentTransaction.create({
      data: {
        idempotencyKey: cleanKey,
        portalUserId: params.portalUserId,
        hmsPatientId: params.patientId,
        hmsInvoiceId: invoice.id,
        hmsInvoiceNumber: invoice.invoiceNumber,
        razorpayOrderId: gw.razorpayOrderId,
        amountPaise: chargePaise,
        currency: 'INR',
        status: PaymentTxStatus.CREATED,
        webhookState: 'NONE',
        openExpiresAt,
      },
    });

    await this.prisma.websiteAuditLog.create({
      data: {
        actorId: params.portalUserId,
        actorType: 'PATIENT',
        action: 'PAYMENT_ORDER_CREATED',
        resourceType: 'PaymentTransaction',
        resourceId: created.id,
        ipAddress: params.meta.ipAddress,
        userAgent: params.meta.userAgent,
        metadata: {
          hmsInvoiceId: invoice.id,
          amountPaise: chargePaise,
          mode: gw.mode,
        },
      },
    });

    return {
      transactionId: created.id,
      razorpayOrderId: created.razorpayOrderId,
      razorpayKeyId: this.razorpayKeyId,
      amountPaise: created.amountPaise,
      currency: created.currency,
      invoiceId: created.hmsInvoiceId,
      invoiceNumber: created.hmsInvoiceNumber,
      status: created.status,
      reused: false,
    };
  }

  /**
   * Verifies Razorpay Standard Checkout HMAC signature on server (`order_id|payment_id`).
   * Never marks an invoice PAID from client callback alone; transitions to VERIFYING until webhook confirms.
   */
  async verifyCheckoutSignature(params: {
    portalUserId: string;
    patientId: string;
    dto: VerifyPaymentCheckoutInput;
    meta: { ipAddress: string; userAgent: string };
  }) {
    const tx = await this.prisma.paymentTransaction.findUnique({
      where: { razorpayOrderId: params.dto.razorpayOrderId },
    });
    if (!tx || tx.hmsPatientId !== params.patientId) {
      throw new NotFoundException('Payment order not found for linked patient');
    }

    const expected = crypto
      .createHmac('sha256', this.razorpayKeySecret)
      .update(`${params.dto.razorpayOrderId}|${params.dto.razorpayPaymentId}`)
      .digest('hex');

    const provided = params.dto.razorpaySignature;
    if (
      provided.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
    ) {
      await this.prisma.websiteAuditLog.create({
        data: {
          actorId: params.portalUserId,
          actorType: 'PATIENT',
          action: 'PAYMENT_CHECKOUT_SIG_INVALID',
          resourceType: 'PaymentTransaction',
          resourceId: tx.id,
          ipAddress: params.meta.ipAddress,
          userAgent: params.meta.userAgent,
        },
      });
      throw new UnauthorizedException('Invalid Razorpay checkout signature');
    }

    let updatedStatus = tx.status;
    if (
      tx.status === PaymentTxStatus.CREATED ||
      tx.status === PaymentTxStatus.AUTHORIZED
    ) {
      const updated = await this.prisma.paymentTransaction.update({
        where: { id: tx.id },
        data: {
          razorpayPaymentId: params.dto.razorpayPaymentId,
          status: PaymentTxStatus.VERIFYING,
        },
      });
      updatedStatus = updated.status;

      await this.prisma.websiteAuditLog.create({
        data: {
          actorId: params.portalUserId,
          actorType: 'PATIENT',
          action: 'PAYMENT_CHECKOUT_VERIFIED',
          resourceType: 'PaymentTransaction',
          resourceId: tx.id,
          ipAddress: params.meta.ipAddress,
          userAgent: params.meta.userAgent,
          metadata: { status: updatedStatus },
        },
      });
    }

    return {
      transactionId: tx.id,
      status: updatedStatus,
      hmsSyncStatus: tx.hmsSyncStatus,
      awaitingWebhookConfirmation: updatedStatus === PaymentTxStatus.VERIFYING,
    };
  }

  /**
   * Verifies Razorpay raw-body HMAC, deduplicates by event ID, safely ignores unknown events,
   * responds 2xx immediately, and dispatches asynchronous queue processing.
   */
  async handleWebhook(params: {
    rawBody: Buffer;
    signatureHeader: string | undefined;
    eventIdHeader: string | undefined;
    payload: Record<string, any>;
    meta: { ipAddress: string; userAgent: string };
  }) {
    if (!params.signatureHeader) {
      throw new UnauthorizedException('Missing X-Razorpay-Signature header');
    }

    const sigMatched = this.razorpayWebhookSecrets.some((secret) => {
      const expectedSig = crypto
        .createHmac('sha256', secret)
        .update(params.rawBody)
        .digest('hex');
      return (
        params.signatureHeader!.length === expectedSig.length &&
        crypto.timingSafeEqual(Buffer.from(params.signatureHeader!), Buffer.from(expectedSig))
      );
    });

    if (!sigMatched) {
      await this.prisma.websiteAuditLog.create({
        data: {
          actorId: 'razorpay-webhook',
          actorType: 'SYSTEM',
          action: 'PAYMENT_WEBHOOK_SIG_INVALID',
          resourceType: 'PaymentWebhookEvent',
          resourceId: params.eventIdHeader || 'unknown',
          ipAddress: params.meta.ipAddress,
          userAgent: params.meta.userAgent,
        },
      });
      throw new UnauthorizedException('Invalid Razorpay webhook signature');
    }

    const eventType = String(params.payload?.event || 'unknown');
    const eventId =
      params.eventIdHeader?.trim() ||
      crypto.createHash('sha256').update(params.rawBody).digest('hex');

    const existingEvent = await this.prisma.paymentWebhookEvent.findUnique({
      where: { eventId },
    });
    if (existingEvent) {
      return { received: true, duplicate: true, eventId };
    }

    const paymentEntity = params.payload?.payload?.payment?.entity;
    const refundEntity = params.payload?.payload?.refund?.entity;
    const orderId = paymentEntity?.order_id || refundEntity?.payment_id || null;
    const paymentId = paymentEntity?.id || refundEntity?.payment_id || null;

    const supportedEvents = new Set([
      'payment.authorized',
      'payment.captured',
      'payment.failed',
      'refund.processed',
    ]);

    if (!supportedEvents.has(eventType)) {
      await this.prisma.paymentWebhookEvent.create({
        data: {
          eventId,
          eventType,
          razorpayOrderId: orderId ? String(orderId) : null,
          razorpayPaymentId: paymentId ? String(paymentId) : null,
          status: 'IGNORED',
          payload: params.payload,
          processedAt: new Date(),
        },
      });
      return { received: true, ignored: true, eventType };
    }

    await this.prisma.paymentWebhookEvent.create({
      data: {
        eventId,
        eventType,
        razorpayOrderId: orderId ? String(orderId) : null,
        razorpayPaymentId: paymentId ? String(paymentId) : null,
        status: 'RECEIVED',
        payload: params.payload,
      },
    });

    const jobData: WebhookJobData = {
      eventId,
      eventType,
      payload: params.payload,
    };

    if (this.webhookQueue) {
      await this.webhookQueue.add(eventType, jobData, {
        jobId: `wh-${eventId.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
        attempts: 5,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 100,
      });
    } else {
      await this.processWebhookEvent(jobData);
    }

    return { received: true, queued: true, eventId };
  }

  /**
   * Processes webhook events idempotently & safely across out-of-order arrivals.
   */
  async processWebhookEvent(data: WebhookJobData): Promise<void> {
    const paymentEntity = data.payload?.payload?.payment?.entity;
    const refundEntity = data.payload?.payload?.refund?.entity;
    const now = new Date();

    if (data.eventType === 'payment.authorized' && paymentEntity) {
      const tx = await this.prisma.paymentTransaction.findUnique({
        where: { razorpayOrderId: String(paymentEntity.order_id) },
      });
      if (tx && tx.status === PaymentTxStatus.CREATED) {
        await this.prisma.paymentTransaction.update({
          where: { id: tx.id },
          data: {
            status: PaymentTxStatus.AUTHORIZED,
            webhookState: 'AUTHORIZED',
            razorpayPaymentId: String(paymentEntity.id),
          },
        });
        await this.prisma.websiteAuditLog.create({
          data: {
            actorId: tx.portalUserId || 'razorpay-webhook',
            actorType: 'SYSTEM',
            action: 'PAYMENT_AUTHORIZED',
            resourceType: 'PaymentTransaction',
            resourceId: tx.id,
            ipAddress: 'webhook',
            userAgent: 'razorpay',
          },
        });
      }
      // Out-of-order: if already CAPTURED/REFUNDED, do NOT downgrade
    } else if (data.eventType === 'payment.captured' && paymentEntity) {
      const tx = await this.prisma.paymentTransaction.findUnique({
        where: { razorpayOrderId: String(paymentEntity.order_id) },
      });
      if (tx) {
        const paymentId = String(paymentEntity.id);
        const alreadyCaptured =
          tx.status === PaymentTxStatus.CAPTURED ||
          tx.status === PaymentTxStatus.PARTIALLY_REFUNDED ||
          tx.status === PaymentTxStatus.REFUNDED;

        if (!alreadyCaptured) {
          await this.prisma.paymentTransaction.update({
            where: { id: tx.id },
            data: {
              status: PaymentTxStatus.CAPTURED,
              webhookState: 'CAPTURED',
              razorpayPaymentId: paymentId,
              openExpiresAt: null,
              failureReason: null,
            },
          });

          await this.prisma.websiteAuditLog.create({
            data: {
              actorId: tx.portalUserId || 'razorpay-webhook',
              actorType: 'SYSTEM',
              action: 'PAYMENT_CAPTURED',
              resourceType: 'PaymentTransaction',
              resourceId: tx.id,
              ipAddress: 'webhook',
              userAgent: 'razorpay',
              metadata: { amountPaise: tx.amountPaise, hmsInvoiceId: tx.hmsInvoiceId },
            },
          });

          await this.enqueueHmsWriteback(tx.id);
          await this.sendPaymentNotification(tx, 'PAYMENT_RECEIPT');
        }
      }
    } else if (data.eventType === 'payment.failed' && paymentEntity) {
      const tx = await this.prisma.paymentTransaction.findUnique({
        where: { razorpayOrderId: String(paymentEntity.order_id) },
      });
      if (
        tx &&
        (tx.status === PaymentTxStatus.CREATED ||
          tx.status === PaymentTxStatus.AUTHORIZED ||
          tx.status === PaymentTxStatus.VERIFYING)
      ) {
        const reason = String(
          paymentEntity.error_description || paymentEntity.error_code || 'Payment failed',
        ).slice(0, 200);
        await this.prisma.paymentTransaction.update({
          where: { id: tx.id },
          data: {
            status: PaymentTxStatus.FAILED,
            webhookState: 'FAILED',
            failureReason: reason,
            openExpiresAt: null,
          },
        });
        await this.prisma.websiteAuditLog.create({
          data: {
            actorId: tx.portalUserId || 'razorpay-webhook',
            actorType: 'SYSTEM',
            action: 'PAYMENT_FAILED',
            resourceType: 'PaymentTransaction',
            resourceId: tx.id,
            ipAddress: 'webhook',
            userAgent: 'razorpay',
            metadata: { reason },
          },
        });
      }
    } else if (data.eventType === 'refund.processed' && refundEntity) {
      const tx = await this.prisma.paymentTransaction.findUnique({
        where: { razorpayPaymentId: String(refundEntity.payment_id) },
      });
      if (tx) {
        const refundAmt = Math.min(
          tx.amountPaise,
          tx.refundedAmountPaise + Number(refundEntity.amount || 0),
        );
        const nextStatus =
          refundAmt >= tx.amountPaise
            ? PaymentTxStatus.REFUNDED
            : PaymentTxStatus.PARTIALLY_REFUNDED;

        await this.prisma.paymentTransaction.update({
          where: { id: tx.id },
          data: {
            refundedAmountPaise: refundAmt,
            status: nextStatus,
            webhookState: nextStatus,
          },
        });
        await this.prisma.websiteAuditLog.create({
          data: {
            actorId: tx.portalUserId || 'razorpay-webhook',
            actorType: 'SYSTEM',
            action: 'PAYMENT_REFUNDED',
            resourceType: 'PaymentTransaction',
            resourceId: tx.id,
            ipAddress: 'webhook',
            userAgent: 'razorpay',
            metadata: { refundedAmountPaise: refundAmt, status: nextStatus },
          },
        });
        await this.sendPaymentNotification(tx, 'PAYMENT_REFUND');
      }
    }

    await this.prisma.paymentWebhookEvent.updateMany({
      where: { eventId: data.eventId },
      data: { status: 'PROCESSED', processedAt: now },
    });
  }

  private async enqueueHmsWriteback(paymentTransactionId: string): Promise<void> {
    if (this.writebackQueue) {
      await this.writebackQueue.add(
        'hms-writeback',
        { paymentTransactionId },
        {
          jobId: `sync-${paymentTransactionId}`,
          attempts: 5,
          backoff: { type: 'exponential', delay: 1500 },
          removeOnComplete: 100,
        },
      );
    } else {
      await this.executeHmsWriteback(paymentTransactionId).catch((err) => {
        this.logger.warn(`Direct writeback deferred (${paymentTransactionId}): ${(err as Error).message}`);
      });
    }
  }

  async executeHmsWriteback(paymentTransactionId: string): Promise<void> {
    const tx = await this.prisma.paymentTransaction.findUnique({
      where: { id: paymentTransactionId },
    });
    if (!tx || !tx.hmsInvoiceId || !tx.razorpayPaymentId) {
      return;
    }
    if (tx.hmsSyncStatus === HmsSyncStatus.SYNCED) {
      return;
    }

    const idemKey = `rzp:${tx.razorpayPaymentId}`;
    try {
      const res = await this.hmsAdapter.recordInvoicePayment(
        tx.hmsInvoiceId,
        {
          amount: Number((tx.amountPaise / 100).toFixed(2)),
          mode: 'UPI',
          transactionRef: tx.razorpayPaymentId,
          notes: `Razorpay Order ${tx.razorpayOrderId}`,
        },
        idemKey,
      );

      await this.prisma.paymentTransaction.update({
        where: { id: tx.id },
        data: {
          hmsSyncStatus: HmsSyncStatus.SYNCED,
          hmsPaymentId: res.payment.id,
          hmsReceiptNumber: res.payment.receiptNumber,
          syncedAt: new Date(),
          lastError: null,
        },
      });

      await this.prisma.websiteAuditLog.create({
        data: {
          actorId: 'hms-writeback-worker',
          actorType: 'SYSTEM',
          action: 'PAYMENT_HMS_SYNCED',
          resourceType: 'PaymentTransaction',
          resourceId: tx.id,
          ipAddress: 'worker',
          userAgent: 'bullmq',
          metadata: { hmsPaymentId: res.payment.id, hmsReceiptNumber: res.payment.receiptNumber },
        },
      });
    } catch (err) {
      const msg = (err as Error).message.slice(0, 300);
      await this.prisma.paymentTransaction.update({
        where: { id: tx.id },
        data: {
          hmsSyncStatus: HmsSyncStatus.RETRYING,
          hmsRetryCount: tx.hmsRetryCount + 1,
          lastError: msg,
        },
      });
      throw err;
    }
  }

  async escalateToDlq(paymentTransactionId: string, errorMsg: string): Promise<void> {
    PaymentsService.dlqAlertCount += 1;
    this.logger.error(
      `[PAYMENT_DLQ_ALERT] Transaction=${paymentTransactionId} moved to DLQ totalDlq=${PaymentsService.dlqAlertCount}: ${errorMsg}`,
    );

    await this.prisma.paymentTransaction.update({
      where: { id: paymentTransactionId },
      data: {
        hmsSyncStatus: HmsSyncStatus.DLQ,
        lastError: errorMsg.slice(0, 300),
      },
    });

    if (this.dlqQueue) {
      await this.dlqQueue.add('dlq-item', { paymentTransactionId, error: errorMsg });
    }

    await this.prisma.websiteAuditLog.create({
      data: {
        actorId: 'hms-writeback-dlq',
        actorType: 'SYSTEM',
        action: 'PAYMENT_HMS_SYNC_DLQ',
        resourceType: 'PaymentTransaction',
        resourceId: paymentTransactionId,
        ipAddress: 'worker',
        userAgent: 'bullmq',
        metadata: { alertCount: PaymentsService.dlqAlertCount },
      },
    });
  }

  async releaseExpiredOpenOrders(now = new Date(), hmsInvoiceId?: string): Promise<number> {
    if (typeof this.prisma.paymentTransaction.updateMany !== 'function') {
      return 0;
    }
    const res = await this.prisma.paymentTransaction.updateMany({
      where: {
        ...(hmsInvoiceId ? { hmsInvoiceId } : {}),
        status: {
          in: [PaymentTxStatus.CREATED, PaymentTxStatus.AUTHORIZED, PaymentTxStatus.VERIFYING],
        },
        openExpiresAt: { lte: now },
      },
      data: {
        status: PaymentTxStatus.FAILED,
        openExpiresAt: null,
        failureReason: 'Order expired before completion',
      },
    });
    return res.count;
  }

  private async applyRefundToTransaction(params: {
    tx: { id: string; amountPaise: number; refundedAmountPaise: number };
    refundPaise: number;
    actorId: string;
    reason: string;
    approvalRequestId?: string;
    meta: { ipAddress: string; userAgent: string };
  }) {
    const totalRefunded = params.tx.refundedAmountPaise + params.refundPaise;
    const nextStatus =
      totalRefunded >= params.tx.amountPaise
        ? PaymentTxStatus.REFUNDED
        : PaymentTxStatus.PARTIALLY_REFUNDED;

    const updated = await this.prisma.paymentTransaction.update({
      where: { id: params.tx.id },
      data: {
        refundedAmountPaise: totalRefunded,
        status: nextStatus,
        webhookState: nextStatus,
      },
    });

    await this.prisma.websiteAuditLog.create({
      data: {
        actorId: params.actorId,
        actorType: 'STAFF',
        action: 'PAYMENT_REFUND_ISSUED',
        resourceType: 'PaymentTransaction',
        resourceId: params.tx.id,
        ipAddress: params.meta.ipAddress,
        userAgent: params.meta.userAgent,
        metadata: {
          refundPaise: params.refundPaise,
          nextStatus,
          reason: params.reason,
          approvalRequestId: params.approvalRequestId ?? null,
        },
      },
    });

    await this.sendPaymentNotification(updated, 'PAYMENT_REFUND');
    return updated;
  }

  async requestRefund(params: {
    txId: string;
    dto: RefundPaymentInput;
    actorId: string;
    meta: { ipAddress: string; userAgent: string };
  }) {
    const tx = await this.prisma.paymentTransaction.findUnique({ where: { id: params.txId } });
    if (!tx) throw new NotFoundException('Payment transaction not found');
    if (
      tx.status !== PaymentTxStatus.CAPTURED &&
      tx.status !== PaymentTxStatus.PARTIALLY_REFUNDED
    ) {
      throw new BadRequestException('Only captured or partially refunded payments can be refunded');
    }

    const refundablePaise = tx.amountPaise - tx.refundedAmountPaise;
    const refundPaise = params.dto.amountPaise ?? refundablePaise;
    if (refundPaise <= 0 || refundPaise > refundablePaise) {
      throw new BadRequestException(`Refund amount must be between 1 and ${refundablePaise} paise`);
    }

    const threshold = this.dualControlThresholdPaise;
    if (refundPaise >= threshold) {
      const approval = await this.prisma.refundApprovalRequest.create({
        data: {
          paymentTransactionId: tx.id,
          amountPaise: refundPaise,
          reason: params.dto.reason,
          status: 'PENDING_APPROVAL',
          requestedByStaffId: params.actorId,
        },
      });
      await this.prisma.websiteAuditLog.create({
        data: {
          actorId: params.actorId,
          actorType: 'STAFF',
          action: 'PAYMENT_REFUND_APPROVAL_REQUESTED',
          resourceType: 'RefundApprovalRequest',
          resourceId: approval.id,
          ipAddress: params.meta.ipAddress,
          userAgent: params.meta.userAgent,
          metadata: { paymentTransactionId: tx.id, amountPaise: refundPaise, thresholdPaise: threshold },
        },
      });
      return {
        approvalRequired: true,
        approvalRequestId: approval.id,
        status: approval.status,
        amountPaise: refundPaise,
        thresholdPaise: threshold,
      };
    }

    return this.applyRefundToTransaction({
      tx,
      refundPaise,
      actorId: params.actorId,
      reason: params.dto.reason,
      meta: params.meta,
    });
  }

  async decideRefundApproval(params: {
    approvalId: string;
    approve: boolean;
    rejectedReason?: string;
    approverStaffId: string;
    meta: { ipAddress: string; userAgent: string };
  }) {
    const req = await this.prisma.refundApprovalRequest.findUnique({
      where: { id: params.approvalId },
    });
    if (!req) {
      throw new NotFoundException('Refund approval request not found');
    }
    if (req.status !== 'PENDING_APPROVAL') {
      throw new BadRequestException(`Refund request already processed (${req.status})`);
    }
    if (req.requestedByStaffId === params.approverStaffId) {
      await this.prisma.websiteAuditLog.create({
        data: {
          actorId: params.approverStaffId,
          actorType: 'STAFF',
          action: 'PAYMENT_REFUND_SELF_APPROVAL_BLOCKED',
          resourceType: 'RefundApprovalRequest',
          resourceId: req.id,
          ipAddress: params.meta.ipAddress,
          userAgent: params.meta.userAgent,
        },
      });
      throw new ForbiddenException(
        'Maker-checker policy: a different FINANCE or ADMIN user must approve this refund',
      );
    }

    if (!params.approve) {
      const rejected = await this.prisma.refundApprovalRequest.update({
        where: { id: req.id },
        data: {
          status: 'REJECTED',
          approvedByStaffId: params.approverStaffId,
          approvedAt: new Date(),
          rejectedReason: params.rejectedReason || 'Rejected by approver',
        },
      });
      await this.prisma.websiteAuditLog.create({
        data: {
          actorId: params.approverStaffId,
          actorType: 'STAFF',
          action: 'PAYMENT_REFUND_REJECTED',
          resourceType: 'RefundApprovalRequest',
          resourceId: req.id,
          ipAddress: params.meta.ipAddress,
          userAgent: params.meta.userAgent,
        },
      });
      return rejected;
    }

    const tx = await this.prisma.paymentTransaction.findUnique({
      where: { id: req.paymentTransactionId },
    });
    if (!tx) {
      throw new NotFoundException('Underlying payment transaction not found');
    }
    const updatedTx = await this.applyRefundToTransaction({
      tx,
      refundPaise: req.amountPaise,
      actorId: params.approverStaffId,
      reason: req.reason,
      approvalRequestId: req.id,
      meta: params.meta,
    });

    const executed = await this.prisma.refundApprovalRequest.update({
      where: { id: req.id },
      data: {
        status: 'EXECUTED',
        approvedByStaffId: params.approverStaffId,
        approvedAt: new Date(),
        razorpayRefundId: `rfnd_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
      },
    });
    await this.prisma.websiteAuditLog.create({
      data: {
        actorId: params.approverStaffId,
        actorType: 'STAFF',
        action: 'PAYMENT_REFUND_APPROVED',
        resourceType: 'RefundApprovalRequest',
        resourceId: req.id,
        ipAddress: params.meta.ipAddress,
        userAgent: params.meta.userAgent,
        metadata: { requestedByStaffId: req.requestedByStaffId, amountPaise: req.amountPaise },
      },
    });
    return { approval: executed, transaction: updatedTx };
  }

  async listRefundApprovals() {
    if (typeof this.prisma.refundApprovalRequest?.findMany !== 'function') {
      return [];
    }
    return this.prisma.refundApprovalRequest.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        requestedBy: { select: { id: true, email: true, role: true } },
        approvedBy: { select: { id: true, email: true, role: true } },
      },
    });
  }

  async runReconciliation(): Promise<{ checked: number; discrepanciesFound: number }> {
    const txs = await this.prisma.paymentTransaction.findMany({
      where: {
        status: {
          in: [
            PaymentTxStatus.CAPTURED,
            PaymentTxStatus.PARTIALLY_REFUNDED,
            PaymentTxStatus.REFUNDED,
          ],
        },
        hmsInvoiceId: { not: null },
      },
    });

    const patientIds = Array.from(new Set(txs.map((t) => t.hmsPatientId)));
    const hmsInvoicesByPatient = new Map<string, HmsInvoiceSummary[]>();
    for (const pid of patientIds) {
      const invs = await this.hmsAdapter.getPatientInvoices(pid).catch(() => []);
      hmsInvoicesByPatient.set(pid, invs);
    }

    let discrepanciesFound = 0;

    for (const tx of txs) {
      const invs = hmsInvoicesByPatient.get(tx.hmsPatientId) ?? [];
      const inv = invs.find((i) => i.id === tx.hmsInvoiceId);
      const matchingPay = inv?.payments.find(
        (p) => tx.razorpayPaymentId && p.transactionRef === tx.razorpayPaymentId,
      );

      if (!matchingPay) {
        discrepanciesFound += 1;
        await this.recordDiscrepancy({
          paymentTxId: tx.id,
          hmsInvoiceId: tx.hmsInvoiceId!,
          hmsPatientId: tx.hmsPatientId,
          razorpayPaymentId: tx.razorpayPaymentId,
          discrepancyType: 'CAPTURED_NOT_IN_HMS',
          razorpayAmountPaise: tx.amountPaise,
          hmsPaidPaise: 0,
        });
      } else {
        const hmsPaidPaise = Math.round(Number(matchingPay.amountInr) * 100);
        if (hmsPaidPaise !== tx.amountPaise) {
          discrepanciesFound += 1;
          await this.recordDiscrepancy({
            paymentTxId: tx.id,
            hmsInvoiceId: tx.hmsInvoiceId!,
            hmsPatientId: tx.hmsPatientId,
            razorpayPaymentId: tx.razorpayPaymentId,
            discrepancyType: 'AMOUNT_MISMATCH',
            razorpayAmountPaise: tx.amountPaise,
            hmsPaidPaise,
          });
        }
      }
    }

    // Check HMS online Razorpay payments that have no captured Website tx
    const capturedRefs = new Set(txs.map((t) => t.razorpayPaymentId).filter(Boolean));
    for (const [pid, invs] of hmsInvoicesByPatient.entries()) {
      for (const inv of invs) {
        for (const pay of inv.payments) {
          if (pay.transactionRef?.startsWith('pay_') && !capturedRefs.has(pay.transactionRef)) {
            discrepanciesFound += 1;
            await this.recordDiscrepancy({
              hmsInvoiceId: inv.id,
              hmsPatientId: pid,
              razorpayPaymentId: pay.transactionRef,
              discrepancyType: 'IN_HMS_NOT_CAPTURED',
              razorpayAmountPaise: 0,
              hmsPaidPaise: Math.round(Number(pay.amountInr) * 100),
            });
          }
        }
      }
    }

    return { checked: txs.length, discrepanciesFound };
  }

  private async recordDiscrepancy(data: {
    paymentTxId?: string;
    hmsInvoiceId: string;
    hmsPatientId: string;
    razorpayPaymentId?: string | null;
    discrepancyType: string;
    razorpayAmountPaise: number;
    hmsPaidPaise: number;
  }) {
    const existing = await this.prisma.paymentReconciliationItem.findFirst({
      where: {
        hmsInvoiceId: data.hmsInvoiceId,
        discrepancyType: data.discrepancyType,
        status: 'OPEN',
        ...(data.razorpayPaymentId ? { razorpayPaymentId: data.razorpayPaymentId } : {}),
      },
    });
    if (existing) return existing;
    return this.prisma.paymentReconciliationItem.create({
      data: {
        paymentTxId: data.paymentTxId ?? null,
        hmsInvoiceId: data.hmsInvoiceId,
        hmsPatientId: data.hmsPatientId,
        razorpayPaymentId: data.razorpayPaymentId ?? null,
        discrepancyType: data.discrepancyType,
        razorpayAmountPaise: data.razorpayAmountPaise,
        hmsPaidPaise: data.hmsPaidPaise,
        status: 'OPEN',
      },
    });
  }

  async listReconciliations() {
    const [items, dlqTransactions] = await Promise.all([
      this.prisma.paymentReconciliationItem.findMany({
        orderBy: { detectedAt: 'desc' },
        take: 100,
      }),
      this.prisma.paymentTransaction.findMany({
        where: { hmsSyncStatus: { in: [HmsSyncStatus.DLQ, HmsSyncStatus.RETRYING] } },
        orderBy: { updatedAt: 'desc' },
        take: 50,
      }),
    ]);
    return {
      items,
      dlqTransactions,
      dlqAlertCount: PaymentsService.dlqAlertCount,
    };
  }

  async createReceiptPdfSignedUrl(params: {
    portalUserId: string;
    patientId: string;
    transactionId: string;
    publicBaseUrl: string;
    meta: { ipAddress: string; userAgent: string };
  }) {
    const tx = await this.prisma.paymentTransaction.findUnique({
      where: { id: params.transactionId },
    });
    if (!tx || tx.hmsPatientId !== params.patientId) {
      throw new NotFoundException('Payment receipt not found for linked patient');
    }

    const pdfBuffer = await buildEphemeralReportPdf({
      title: `Payment Receipt ${tx.hmsReceiptNumber || tx.razorpayOrderId}`,
      subtitle: `Invoice: ${tx.hmsInvoiceNumber || tx.hmsInvoiceId || '-'} | Status: ${tx.status}`,
      lines: [
        `Transaction Ref: ${tx.razorpayPaymentId || tx.razorpayOrderId}`,
        `Amount Paid: INR ${(tx.amountPaise / 100).toFixed(2)}`,
        `Refunded: INR ${(tx.refundedAmountPaise / 100).toFixed(2)}`,
        `HMS Sync: ${tx.hmsSyncStatus} (${tx.hmsReceiptNumber || 'Pending'})`,
      ],
    });

    await this.prisma.websiteAuditLog.create({
      data: {
        actorId: params.portalUserId,
        actorType: 'PATIENT',
        action: 'PAYMENT_RECEIPT_PDF_SIGNED',
        resourceType: 'PaymentTransaction',
        resourceId: tx.id,
        ipAddress: params.meta.ipAddress,
        userAgent: params.meta.userAgent,
      },
    });

    return this.reportStorage.storeEphemeralPdf({
      pdfBuffer,
      fileName: `receipt-${tx.hmsReceiptNumber || tx.id}.pdf`,
      publicBaseUrl: params.publicBaseUrl,
    });
  }

  private async sendPaymentNotification(
    tx: {
      portalUserId: string | null;
      hmsInvoiceNumber: string | null;
      hmsReceiptNumber: string | null;
      hmsInvoiceId: string | null;
      createdAt: Date;
    },
    templateKey: 'PAYMENT_RECEIPT' | 'PAYMENT_REFUND',
  ) {
    if (!tx.portalUserId) return;
    try {
      const user = await this.prisma.portalUser.findUnique({
        where: { id: tx.portalUserId },
        select: { mobileE164: true },
      });
      if (!user || user.mobileE164.includes('erased.local')) return;
      await this.notifications.sendBookingEvent({
        templateKey,
        mobileE164: user.mobileE164,
        appointmentNumber: tx.hmsReceiptNumber || tx.hmsInvoiceNumber || tx.hmsInvoiceId || 'PAY',
        appointmentDate: new Date().toISOString().slice(0, 10),
        startTime: new Date().toISOString().slice(11, 16),
      });
    } catch {
      // Non-fatal notification failure
    }
  }
}
