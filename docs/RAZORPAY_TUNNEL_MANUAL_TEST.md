# Razorpay Test-Mode Tunnel Verification & Webhook Secret Rotation

Use this runbook to verify live Razorpay **Test Mode** (`rzp_test_*`) checkout callbacks and signed webhooks against your local BFF before deploying to staging.

> **Safety Gate:** `PaymentsService` refuses startup if `RAZORPAY_KEY_ID` starts with `rzp_live_` unless **both** `ALLOW_LIVE_PAYMENTS=true` AND `NODE_ENV=production` are set. Keep `rzp_test_*` keys during all manual/staging verification.

---

## 1. Prerequisites

1. A Razorpay Dashboard **Test Mode** API key pair (`rzp_test_...` + secret).
2. A local HTTPS tunnel tool (`cloudflared` or `ngrok`).
3. Local PostgreSQL, Redis, HMS API (`:4000`), Website BFF (`:4100`), and Web (`:3100`) running.

---

## 2. Expose Local BFF Over HTTPS Tunnel

```bash
# Option A: Cloudflare Quick Tunnel (no account required)
cloudflared tunnel --url http://127.0.0.1:4100

# Option B: ngrok
ngrok http 4100
```

Copy the HTTPS forwarding URL (e.g., `https://example-abc.trycloudflare.com`).

---

## 3. Configure Razorpay Dashboard Test Webhook

In **Razorpay Dashboard -> Settings -> Webhooks (Test Mode)**:

- **Webhook URL:** `https://<tunnel-host>/api/v1/payments/webhooks/razorpay`
- **Secret:** Generate a 32+ character secret and set it in `.env` as `RAZORPAY_WEBHOOK_SECRET`.
- **Events to subscribe:**
  - `payment.authorized`
  - `payment.captured`
  - `payment.failed`
  - `refund.processed`

---

## 4. Configure `.env` & Restart Stack

```bash
export RAZORPAY_KEY_ID="rzp_test_xxxxxxxxxxxx"
export RAZORPAY_KEY_SECRET="your_razorpay_test_key_secret"
export RAZORPAY_WEBHOOK_SECRET="your_new_webhook_secret"
export ALLOW_LIVE_PAYMENTS=false

# Start Web (:3100), BFF (:4100), HMS (:4000) in non-production test/dev mode
```

---

## 5. Manual Verification Checklist

1. Log in to **Patient Portal** (`/en/portal/login`), open **Invoices & Payments**, and click **Pay Full Balance** (or enter a **Partial Amount**).
2. Confirm Razorpay Standard Checkout modal loads (`https://checkout.razorpay.com`).
3. Complete payment using Razorpay Test UPI (`success@razorpay`) or Test Card.
4. Observe in BFF logs:
   - `POST /api/v1/payments/patients/:patientId/verify` moves status to `VERIFYING`.
   - Inbound Razorpay webhook arrives at `/api/v1/payments/webhooks/razorpay` with valid `X-Razorpay-Signature`, enqueues BullMQ job `wh-...`, transitions payment to `CAPTURED`, and writes back to HMS `POST /billing/invoices/:id/payments` with `Idempotency-Key: rzp:<paymentId>`.
5. Verify in **HMS Billing** that invoice status updates cleanly (`PAID` or `PARTIALLY_PAID`) and a `REC-...` receipt number is populated.
6. Test **closed-browser recovery**: start a new order, close the browser tab right after Razorpay test authorization without hitting `/verify`, wait for the Razorpay webhook, and confirm HMS still receives the captured payment.
7. Download receipt PDF and confirm Hindi/English characters render cleanly.

---

## 6. Zero-Downtime Webhook Secret Rotation

To rotate `RAZORPAY_WEBHOOK_SECRET` without dropping in-flight Razorpay retries:

1. **Step 1 (Dual Active Secrets):** Keep the current secret in `RAZORPAY_WEBHOOK_SECRET_PREVIOUS` and set the newly generated secret in `RAZORPAY_WEBHOOK_SECRET` (BFF checks timing-safe HMAC against both secrets):
   ```env
   RAZORPAY_WEBHOOK_SECRET="<new_32char_secret>"
   RAZORPAY_WEBHOOK_SECRET_PREVIOUS="<old_32char_secret>"
   ```
   *(Multiple comma-separated previous secrets are also supported in `RAZORPAY_WEBHOOK_SECRET_PREVIOUS`.)*
2. **Step 2 (Roll BFF):** Deploy/restart all BFF replicas so every instance accepts both secrets.
3. **Step 3 (Cut Over in Razorpay Dashboard):** Update the webhook secret in Razorpay Dashboard to `<new_32char_secret>`.
4. **Step 4 (Retire Old Secret):** Wait 24 hours (for any Razorpay retry backoff window), remove `RAZORPAY_WEBHOOK_SECRET_PREVIOUS`, and re-deploy.
