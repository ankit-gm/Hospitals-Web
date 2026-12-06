import crypto from 'node:crypto';
import { expect, test } from '@playwright/test';

const BFF_URL = process.env.NEXT_PUBLIC_BFF_URL || 'http://localhost:4100/api/v1';
const RZP_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || 'rzp_test_secret_change_in_prod';
const RZP_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || 'rzp_webhook_secret_change_in_prod';

function generateDevSeedTotp(email: string): string {
  const key = crypto
    .createHash('sha256')
    .update(`dev-only-totp-seed:${email.toLowerCase()}`)
    .digest()
    .subarray(0, 20);
  const step = Math.floor(Date.now() / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(step));
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binCode =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);
  return String(binCode % 1_000_000).padStart(6, '0');
}

function signWebhookBody(payload: Record<string, unknown>) {
  const raw = JSON.stringify(payload);
  const sig = crypto.createHmac('sha256', RZP_WEBHOOK_SECRET).update(raw).digest('hex');
  return { raw, sig };
}

test.describe('Phase 5B: Razorpay Test Mode Checkout, Signed Webhooks, Partial Pay, Retry & Reconciliation', () => {
  test('processes partial payment, verifies checkout signature, handles failed retry, signed webhooks, receipt PDF, and admin reconciliation', async ({
    page,
  }) => {
    // 1. Login to portal
    await page.goto('/en/portal/login');
    await page.locator('#portal-mobile').fill('+919819901001');
    await page.getByTestId('portal-send-otp-btn').click();
    await expect(page.locator('#portal-otp')).toBeVisible();
    await page.locator('#portal-otp').fill('123456');
    await page.locator('#portal-consent').check();
    await page.getByTestId('portal-verify-otp-btn').click();
    await expect(page).toHaveURL(/\/en\/portal$/);

    // 2. Open Invoices & Payments tab
    await page.getByTestId('portal-tab-invoices').click();
    await expect(page.getByTestId('pay-full-inv-mock-pat-john-1')).toBeVisible({ timeout: 10_000 });

    // 3. Rejects bad webhook signature (401)
    const badWh = await page.request.post(`${BFF_URL}/payments/webhooks/razorpay`, {
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': 'tampered-signature',
        'x-razorpay-event-id': `evt_bad_${Date.now()}`,
      },
      data: { event: 'payment.captured' },
    });
    expect(badWh.status()).toBe(401);

    // 4. First attempt: click Pay Full Balance -> fails via signed payment.failed webhook -> tests recovery retry path
    await page.getByTestId('pay-full-inv-mock-pat-john-1').click();
    await expect(page.getByTestId('active-razorpay-order')).toBeVisible({ timeout: 10_000 });
    const firstOrderText = await page.getByTestId('active-razorpay-order').innerText();
    const firstOrderId = firstOrderText.match(/order_[a-zA-Z0-9_]+/)?.[0]!;
    expect(firstOrderId).toBeTruthy();

    const failPayload = {
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: `pay_fail_${Date.now()}`,
            order_id: firstOrderId,
            error_description: 'Simulated bank decline in test mode',
          },
        },
      },
    };
    const signedFail = signWebhookBody(failPayload);
    const failWhRes = await page.request.post(`${BFF_URL}/payments/webhooks/razorpay`, {
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': signedFail.sig,
        'x-razorpay-event-id': `evt_fail_${Date.now()}`,
      },
      data: signedFail.raw,
    });
    expect(failWhRes.status()).toBe(200);

    // Wait until async webhook worker transitions open order to FAILED cleanly, then retry partial payment (INR 200)
    await expect
      .poll(
        async () => {
          const listRes = await page.request.get(
            `${BFF_URL}/payments/patients/mock-pat-john/transactions`,
          );
          const list = (await listRes.json()) as Array<{ razorpayOrderId: string; status: string }>;
          return list.find((t) => t.razorpayOrderId === firstOrderId)?.status;
        },
        { timeout: 10_000 },
      )
      .toBe('FAILED');

    await page.getByTestId('partial-amt-inv-mock-pat-john-1').fill('200');
    await page.getByTestId('pay-partial-inv-mock-pat-john-1').click();
    await expect(page.getByTestId('active-razorpay-order')).toContainText('INR 200.00', {
      timeout: 10_000,
    });
    await expect(page.getByTestId('payment-verifying-banner')).toBeVisible({ timeout: 10_000 });

    const secondOrderText = await page.getByTestId('active-razorpay-order').innerText();
    const secondOrderId = secondOrderText.match(/order_[a-zA-Z0-9_]+/)?.[0]!;
    expect(secondOrderId).toBeTruthy();
    expect(secondOrderId).not.toBe(firstOrderId);

    // 5. Client checkout HMAC signature verify moves to VERIFYING without marking CAPTURED yet
    const paymentId = `pay_test_${Date.now()}`;
    const checkoutSig = crypto
      .createHmac('sha256', RZP_KEY_SECRET)
      .update(`${secondOrderId}|${paymentId}`)
      .digest('hex');

    const verifyStatus = await page.evaluate(
      async ({ bff, orderId, payId, sig }) => {
        const csrfCookie =
          document.cookie
            .split(';')
            .map((p) => p.trim().split('='))
            .find(([k]) => k === 'csrf_token')?.[1] || '';
        const res = await fetch(`${bff}/payments/patients/mock-pat-john/verify`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'x-csrf-token': decodeURIComponent(csrfCookie),
          },
          body: JSON.stringify({
            razorpayOrderId: orderId,
            razorpayPaymentId: payId,
            razorpaySignature: sig,
          }),
        });
        return { status: res.status, body: await res.json() };
      },
      { bff: BFF_URL, orderId: secondOrderId, payId: paymentId, sig: checkoutSig },
    );
    expect(verifyStatus.status).toBe(200);
    expect(verifyStatus.body.status).toBe('VERIFYING');

    // 6. Send signed payment.captured webhook & replay same eventId to verify deduplication
    const capPayload = {
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: paymentId,
            order_id: secondOrderId,
            amount: 20000,
          },
        },
      },
    };
    const signedCap = signWebhookBody(capPayload);
    const capEventId = `evt_cap_${Date.now()}`;
    const capRes1 = await page.request.post(`${BFF_URL}/payments/webhooks/razorpay`, {
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': signedCap.sig,
        'x-razorpay-event-id': capEventId,
      },
      data: signedCap.raw,
    });
    expect(capRes1.status()).toBe(200);

    const capRes2 = await page.request.post(`${BFF_URL}/payments/webhooks/razorpay`, {
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': signedCap.sig,
        'x-razorpay-event-id': capEventId,
      },
      data: signedCap.raw,
    });
    expect(capRes2.status()).toBe(200);
    expect((await capRes2.json()).duplicate).toBe(true);

    // Reload portal Invoices tab and download ephemeral receipt PDF
    await page.reload();
    await page.getByTestId('portal-tab-invoices').click();
    await expect(page.getByTestId(`receipt-pdf-${secondOrderId}`)).toBeVisible({ timeout: 10_000 });
    await page.getByTestId(`receipt-pdf-${secondOrderId}`).click();
    await expect(page.getByTestId('signed-pdf-banner')).toBeVisible({ timeout: 10_000 });

    const receiptUrl = await page.getByTestId('signed-pdf-link').getAttribute('href');
    const pdfRes = await page.request.get(receiptUrl!);
    expect(pdfRes.status()).toBe(200);
    expect((await pdfRes.body()).subarray(0, 5).toString('utf8')).toBe('%PDF-');

    // 7. Staff reconciliation admin page uses real Staff Login + TOTP 2FA (no X-Staff-Key)
    await page.goto('/en/admin/payments');
    await page.getByTestId('staff-email-input').fill('finance@hospital.local');
    await page.getByTestId('staff-password-input').fill('Finance@Hospital2026!');
    await page.getByTestId('staff-login-btn').click();

    await expect(page.getByTestId('staff-totp-input')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('staff-totp-input').fill(generateDevSeedTotp('finance@hospital.local'));
    await page.getByTestId('staff-verify-2fa-btn').click();

    await expect(page.getByTestId('staff-role-badge')).toContainText('FINANCE', { timeout: 10_000 });
    await expect(page.getByTestId('reconciliation-items-card')).toBeVisible({ timeout: 10_000 });
    await page.getByTestId('run-reconcile-btn').click();
    await expect(page.getByTestId('dlq-items-card')).toBeVisible();
  });
});
