import crypto from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

const HMS_BASE = process.env.HMS_API_BASE_URL || 'http://127.0.0.1:4000/api/v1';
const HMS_DB_URL = (
  process.env.HMS_DATABASE_URL || 'postgresql://ankityadav@localhost:5432/hms_db'
).split('?')[0]!;
const RZP_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || 'rzp_test_secret_change_in_prod';
const RZP_WEBHOOK_SECRET =
  process.env.RAZORPAY_WEBHOOK_SECRET || 'rzp_webhook_secret_change_in_prod';

function assertDevEnvironmentOnly() {
  const webDb = process.env.WEBSITE_DATABASE_URL || '';
  if (!HMS_BASE.includes('localhost') && !HMS_BASE.includes('127.0.0.1')) {
    throw new Error(`Refusing to run payment E2E against non-local HMS: ${HMS_BASE}`);
  }
  if (webDb && !webDb.includes('localhost') && !webDb.includes('127.0.0.1')) {
    throw new Error('Refusing to run payment E2E against non-local website_db');
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run payment E2E when NODE_ENV=production');
  }
}

async function hmsFetch<T>(
  path: string,
  init: RequestInit = {},
  bearer?: string,
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (bearer) headers.set('Authorization', `Bearer ${bearer}`);
  const res = await fetch(`${HMS_BASE}${path}`, { ...init, headers });
  const text = await res.text();
  const parsed = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(`HMS ${path} HTTP ${res.status}: ${text}`);
  }
  return (parsed.data ?? parsed) as T;
}

describe('Real-HMS End-to-End Razorpay Payment Flow (Dev HMS DB)', () => {
  let app: INestApplication;
  let bffBaseUrl: string;
  let prisma: PrismaService;

  let hmsInvoiceId = '';
  let razorpayOrderId = '';
  let razorpayPaymentId = '';
  let webhookEventId = '';
  let portalUserId = '';

  beforeAll(async () => {
    assertDevEnvironmentOnly();

    process.env.HMS_ADAPTER_MODE = 'existing';
    process.env.HMS_API_BASE_URL = HMS_BASE;
    process.env.HMS_SERVICE_EMAIL = 'bff.service@hospital.local';
    process.env.HMS_SERVICE_PASSWORD = process.env.HMS_SERVICE_PASSWORD_E2E || 'Hospital@2026!';
    process.env.OTP_SANDBOX_MODE = 'true';
    process.env.SEARCH_MODE = 'memory';
    process.env.RAZORPAY_KEY_ID = 'rzp_test_sandbox';
    process.env.RAZORPAY_KEY_SECRET = RZP_KEY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = RZP_WEBHOOK_SECRET;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();

    const server = await app.listen(0, '127.0.0.1');
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    bffBaseUrl = `http://127.0.0.1:${port}/api/v1`;
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    // Clean up website_db test artifacts
    if (prisma) {
      if (razorpayOrderId) {
        await prisma.paymentTransaction
          .deleteMany({ where: { razorpayOrderId } })
          .catch(() => undefined);
      }
      if (webhookEventId) {
        await prisma.paymentWebhookEvent
          .deleteMany({ where: { eventId: webhookEventId } })
          .catch(() => undefined);
      }
      if (portalUserId) {
        await prisma.websiteAuditLog
          .deleteMany({ where: { actorId: portalUserId } })
          .catch(() => undefined);
      }
    }

    // Clean up dev hms_db temporary invoice/payment/idempotency records via psql if invoice was created
    if (hmsInvoiceId) {
      const { execFileSync } = await import('node:child_process');
      const sql = `
        DELETE FROM payments WHERE "invoiceId" = '${hmsInvoiceId}';
        DELETE FROM invoice_items WHERE "invoiceId" = '${hmsInvoiceId}';
        DELETE FROM invoices WHERE id = '${hmsInvoiceId}' OR notes LIKE 'Real-HMS E2E Payment Test%';
        DELETE FROM idempotency_records WHERE "idempotencyKey" LIKE 'rzp:%' OR "idempotencyKey" LIKE 'real-hms-pay-%';
      `;
      try {
        execFileSync('psql', [HMS_DB_URL, '-v', 'ON_ERROR_STOP=1', '-c', sql], {
          stdio: 'pipe',
        });
      } catch {
        // Best-effort cleanup for local dev DB
      }
    }

    await app?.close();
  });

  it('creates server-priced order from live HMS invoice, verifies checkout, processes signed webhook via BullMQ, syncs payment to real HMS, and serves ephemeral receipt PDF', async () => {
    const { execFileSync } = await import('node:child_process');
    if (!HMS_DB_URL.includes('hms_db') || (!HMS_DB_URL.includes('localhost') && !HMS_DB_URL.includes('127.0.0.1'))) {
      throw new Error(`Refusing non-dev HMS_DB_URL: ${HMS_DB_URL}`);
    }

    // 1. Seed a temporary INR 500 finalized invoice in dev hms_db for seeded patient (+919819901001)
    const bffServiceLogin = await hmsFetch<{ accessToken: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'bff.service@hospital.local',
        password: process.env.HMS_SERVICE_PASSWORD_E2E || 'Hospital@2026!',
      }),
    });
    const patients = await hmsFetch<Array<{ id: string }>>(
      `/patients/lookup?mobile=${encodeURIComponent('+919819901001')}`,
      {},
      bffServiceLogin.accessToken,
    );
    expect(patients.length).toBeGreaterThanOrEqual(1);
    const hmsPatientId = patients[0]!.id;

    hmsInvoiceId = crypto.randomUUID();
    const itemId = crypto.randomUUID();
    const invNum = `INV-E2E-${Date.now()}`;
    execFileSync(
      'psql',
      [
        HMS_DB_URL,
        '-v',
        'ON_ERROR_STOP=1',
        '-c',
        `
        INSERT INTO invoices (id, "invoiceNumber", "patientId", status, subtotal, "discountTotal", "taxTotal", "totalAmount", "paidAmount", "balanceAmount", notes, "finalizedAt", "createdAt", "updatedAt")
        VALUES ('${hmsInvoiceId}', '${invNum}', '${hmsPatientId}', 'FINALIZED', 500.00, 0.00, 0.00, 500.00, 0.00, 500.00, 'Real-HMS E2E Payment Test (auto-cleaned)', NOW(), NOW(), NOW());
        INSERT INTO invoice_items (id, "invoiceId", name, category, "unitPrice", quantity, "discountAmount", "taxRate", "taxAmount", "totalAmount", "createdAt", "updatedAt")
        VALUES ('${itemId}', '${hmsInvoiceId}', 'E2E OPD Consultation Fee', 'CONSULTATION', 500.00, 1, 0.00, 0.00, 0.00, 500.00, NOW(), NOW());
        `,
      ],
      { stdio: 'pipe' },
    );

    // 2. Portal OTP login on BFF
    const otpReq = await fetch(`${bffBaseUrl}/auth/otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '+919819901001', captchaToken: 'dev-bypass' }),
    });
    expect(otpReq.status).toBe(200);

    const otpVer = await fetch(`${bffBaseUrl}/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mobile: '+919819901001',
        otp: '123456',
        dpdpConsent: true,
      }),
    });
    expect(otpVer.status).toBe(200);
    const setCookies = otpVer.headers.getSetCookie();
    const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
    const csrfCookie =
      setCookies
        .map((c) => c.split(';')[0]?.split('='))
        .find((kv) => kv?.[0] === 'csrf_token')?.[1] || '';
    const loginJson = (await otpVer.json()) as { user: { id: string } };
    portalUserId = loginJson.user.id;

    // 3. Create payment order via BFF (amount read authoritatively from real HMS invoice = 50000 paise)
    const orderRes = await fetch(`${bffBaseUrl}/payments/patients/${hmsPatientId}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        'x-csrf-token': decodeURIComponent(csrfCookie),
        'Idempotency-Key': `real-hms-pay-${Date.now()}`,
      },
      body: JSON.stringify({ invoiceId: hmsInvoiceId, paymentType: 'FULL' }),
    });
    expect(orderRes.status).toBe(201);
    const orderJson = (await orderRes.json()) as {
      transactionId: string;
      razorpayOrderId: string;
      amountPaise: number;
    };
    razorpayOrderId = orderJson.razorpayOrderId;
    expect(orderJson.amountPaise).toBe(50000);

    // 4. Checkout signature verify -> VERIFYING (not yet CAPTURED)
    razorpayPaymentId = `pay_realhms_${Date.now()}`;
    const checkoutSig = crypto
      .createHmac('sha256', RZP_KEY_SECRET)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');

    const verifyRes = await fetch(`${bffBaseUrl}/payments/patients/${hmsPatientId}/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        'x-csrf-token': decodeURIComponent(csrfCookie),
      },
      body: JSON.stringify({
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature: checkoutSig,
      }),
    });
    expect(verifyRes.status).toBe(200);
    expect((await verifyRes.json()).status).toBe('VERIFYING');

    // 5. Deliver signed payment.captured webhook -> triggers BullMQ HMS write-back
    const whPayload = {
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: razorpayPaymentId,
            order_id: razorpayOrderId,
            amount: 50000,
          },
        },
      },
    };
    const raw = JSON.stringify(whPayload);
    const whSig = crypto.createHmac('sha256', RZP_WEBHOOK_SECRET).update(raw).digest('hex');
    webhookEventId = `evt_realhms_${Date.now()}`;

    const whRes = await fetch(`${bffBaseUrl}/payments/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': whSig,
        'x-razorpay-event-id': webhookEventId,
      },
      body: raw,
    });
    expect(whRes.status).toBe(200);

    // 6. Wait for async webhook + BullMQ writeback to sync to real HMS
    let txSynced: any = null;
    for (let i = 0; i < 40; i += 1) {
      const listRes = await fetch(
        `${bffBaseUrl}/payments/patients/${hmsPatientId}/transactions`,
        { headers: { Cookie: cookieHeader } },
      );
      const list = (await listRes.json()) as any[];
      const match = list.find((t) => t.razorpayOrderId === razorpayOrderId);
      if (match?.status === 'CAPTURED' && match?.hmsSyncStatus === 'SYNCED') {
        txSynced = match;
        break;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    expect(txSynced).toBeTruthy();
    expect(txSynced.hmsReceiptNumber).toMatch(/^REC-/);

    // 7. Verify live HMS invoice ledger is now PAID with balanceAmountInr = 0
    const hmsInvoices = await hmsFetch<
      Array<{
        id: string;
        status: string;
        balanceAmountInr: number | string;
        payments: Array<{ transactionRef: string | null }>;
      }>
    >(`/bff/patients/${hmsPatientId}/invoices`, {}, bffServiceLogin.accessToken);
    const updatedInv = hmsInvoices.find((inv) => inv.id === hmsInvoiceId);
    expect(updatedInv).toBeDefined();
    expect(updatedInv!.status).toBe('PAID');
    expect(Number(updatedInv!.balanceAmountInr)).toBe(0);
    expect(updatedInv!.payments.some((p) => p.transactionRef === razorpayPaymentId)).toBe(true);

    // 8. Generate and download ephemeral receipt PDF
    const pdfCreateRes = await fetch(
      `${bffBaseUrl}/payments/patients/${hmsPatientId}/transactions/${orderJson.transactionId}/receipt-pdf`,
      {
        method: 'POST',
        headers: {
          Cookie: cookieHeader,
          'x-csrf-token': decodeURIComponent(csrfCookie),
        },
      },
    );
    expect(pdfCreateRes.status).toBe(200);
    const pdfMeta = (await pdfCreateRes.json()) as { signedUrl: string };
    const unauthDownload = await fetch(pdfMeta.signedUrl);
    expect(unauthDownload.status).toBe(401);

    const pdfDownload = await fetch(pdfMeta.signedUrl, {
      headers: { Cookie: cookieHeader },
    });
    expect(pdfDownload.status).toBe(200);
    const pdfHead = Buffer.from(await pdfDownload.arrayBuffer()).subarray(0, 5).toString('utf8');
    expect(pdfHead).toBe('%PDF-');
  }, 30_000);
});
