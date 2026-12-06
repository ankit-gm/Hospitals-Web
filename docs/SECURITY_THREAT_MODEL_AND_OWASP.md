# Security Review, OWASP Top 10 Checklist & Threat Model

**Scope:** `Hospital-Management-System` (`apps/api`, branch `feat/website-bff-integration`) and `hospital-website` (`apps/web`, `apps/cms`, `apps/api`, `packages/shared`).

---

## 1. Fixes Applied During Security Audit

1. **Replaced Shared Static `X-Staff-Key` with Full Staff Auth, AES-256-GCM 2FA & Maker-Checker RBAC**:
   - Individual staff accounts (`StaffUser`), `scrypt` password hashes (`N=16384, r=8, p=1, keylen=64`), password complexity policy (`>= 12` chars), and 5-attempt lockout (`15m`).
   - RFC-6238 TOTP secrets encrypted at rest using **AES-256-GCM** (`STAFF_TOTP_ENCRYPTION_KEY`), 6 single-use HMAC-hashed **recovery codes**, strict **TOTP step replay protection** (`step <= lastTotpStep` rejected), 2FA lockout, and full enrollment flow (`beginTotpEnrollment` -> `confirmTotpEnrollment`).
   - Completely separate JWT secrets (`STAFF_JWT_ACCESS_SECRET` / `STAFF_JWT_REFRESH_SECRET`), issuer (`hospital-bff-staff`), audience (`hospital-staff`), cookies (`staff_access_token`, `staff_refresh_token`, `staff_csrf_token`), and refresh token rotation with **token-family reuse detection**.
   - Startup guard refuses `ALLOW_DEV_STAFF_SEED=true` and any `isSeeded: true` active database accounts in `NODE_ENV=production`.
   - Refunds require **fresh 2FA step-up** AND **second-person maker-checker approval** (`FINANCE` or `ADMIN`, blocking self-approval) above `REFUND_DUAL_CONTROL_THRESHOLD_PAISE`.
   - Admin UI routes enforce `robots: { index: false, follow: false, nocache: true }` + `X-Robots-Tag: noindex, nofollow, noarchive` + `Cache-Control: no-store`, strict `5/min` login/2FA throttling, and optional `ADMIN_IP_ALLOWLIST` CIDR enforcement.
2. **XSS Prevention on `<script type="application/ld+json">` (`hospital-website/apps/web`)**:
   - Added `serializeSafeJsonLd()` in [seo.ts](file:///Users/ankityadav/Desktop/hospital-website/apps/web/src/lib/seo.ts) escaping `<`, `>`, `&`, `\u2028`, `\u2029` across all JSON-LD blocks in `page.tsx`, `doctors/[slug]/page.tsx`, and `privacy/page.tsx`.
3. **SSRF & Path-Injection Hardening (`hospital-website/apps/api`)**:
   - Added `assertSafeHmsId()` + `encodeURIComponent()` on every HMS REST path interpolation inside [existing-hms.adapter.ts](file:///Users/ankityadav/Desktop/hospital-website/apps/api/src/modules/hms-adapter/existing-hms.adapter.ts), preventing `../` traversal or query smuggling via patient/invoice/attachment IDs.
4. **Razorpay Live-Key Startup Guard & Webhook Rotation**:
   - Refuses startup on `rzp_live_*` keys unless **both** `ALLOW_LIVE_PAYMENTS=true` AND `NODE_ENV=production`.
   - Supports dual active webhook secrets (`RAZORPAY_WEBHOOK_SECRET` + `RAZORPAY_WEBHOOK_SECRET_PREVIOUS`) for zero-downtime secret rotation.
5. **Transitive Dependency Overrides (`pnpm-workspace.yaml`)**:
   - Pinned patched versions of `body-parser`, `multer`, `lodash`, `qs`, `js-yaml`, `postcss`, `tmp`, `dompurify`, `picomatch`, `happy-dom`, `cross-spawn`, and `ajv`.

---

## 2. OWASP Top 10 (2021) Verification Checklist

| OWASP Category | Control Status & Evidence |
| :--- | :--- |
| **A01: Broken Access Control** | **Verified.** Portal uses `PortalAuthGuard` + `PatientOwnershipGuard` enforcing `PatientLink` membership per `patientId`; IDOR tests cover visits, Rx, labs, radiology attachments, invoices, receipts, and teleconsult rooms. HMS `WEBSITE_BFF` role is blocked from `GET /patients`, `GET /patients/:id`, and staff/admin routes, capped at 30 distinct `patientId`s/min (`BffRateLimitGuard`), and IP-allowlisted (`BFF_ALLOWED_IPS`). Staff admin endpoints enforce `StaffAuthGuard` + `StaffPermission` RBAC + maker-checker refund approval. |
| **A02: Cryptographic Failures** | **Verified.** Patient OTPs HMAC-hashed (`OTP_HASH_SECRET`); Staff passwords hashed with documented `scrypt` (`N=16384, r=8, p=1`); Staff TOTP secrets encrypted at rest with AES-256-GCM; recovery codes HMAC-hashed single-use; JWT secrets disjoint between Portal & Staff; TLS enforced in deployment + `Secure` cookies in production. |
| **A03: Injection (SQLi / XSS / Path)** | **Verified.** Both backends use parameterized Prisma queries (no string-concatenated SQL; HMS `pg_advisory_xact_lock` uses Prisma tagged template literals). Strict `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`) + Zod schemas on all inputs. `serializeSafeJsonLd` escapes `<script>` breakouts; `assertSafeHmsId` blocks path traversal on HMS calls. |
| **A04: Insecure Design** | **Verified.** Redis slot locks (Lua atomic acquire/extend/release), PostgreSQL transactional advisory locks + unique constraints on HMS appointments, `Idempotency-Key` with 422 payload mismatch detection, server-authoritative invoice pricing (`balanceAmountInr`), `OPEN_ORDER_EXISTS` double-pay lock, webhook-first `CAPTURED` state machine (`verify` only reaches `VERIFYING`), and maker-checker refunds. |
| **A05: Security Misconfiguration** | **Verified.** Production startup fails fast on missing/down Redis (`RedisService`), `OTP_SANDBOX_MODE=true`, `ALLOW_DEV_STAFF_SEED=true`, seeded `StaffUser` rows in DB, `rzp_live_*` without `ALLOW_LIVE_PAYMENTS=true && NODE_ENV=production`, or weak/shared JWT/TOTP secrets. Helmet headers, CSP, strict production CORS (`WEB_ORIGIN`), and `ADMIN` `noindex`/`no-store` enabled. |
| **A06: Vulnerable & Outdated Components** | **Audited & Patched (Partial Accepted Risk).** `pnpm-workspace.yaml` overrides eliminated `body-parser`, `multer`, `lodash`, `qs`, `js-yaml`, `postcss`, `tmp`, `dompurify`, `picomatch`, `happy-dom`, `cross-spawn`, `ajv` advisories. Remaining upstream-pinned items (including `next@15.4.11` required by `@payloadcms/next@3.94.2`) are listed in Section 4. |
| **A07: Identification & Authentication Failures** | **Verified.** Patient OTP expiry (5m), single-use consumption, 5-attempt lockout, per-mobile/IP throttling, and booking OTP mobile binding; Staff email+password+AES-GCM TOTP 2FA with step replay protection, single-use recovery codes, refresh token rotation with reuse detection, and 5-attempt lockout. |
| **A08: Software & Data Integrity Failures** | **Verified.** Raw-body HMAC-SHA256 verification on both Razorpay webhooks (`X-Razorpay-Signature`, dual secret rotation) and CMS webhooks (`X-CMS-Signature`). Client checkout amounts/signatures cannot mark payments `CAPTURED`. Ephemeral receipt/report PDFs are HMAC-signed single-use URLs (`ttl=60s`). |
| **A09: Security Logging & Monitoring Failures** | **Verified.** Pino PII/PHI redaction (`PINO_REDACT_CONFIG`: OTPs, passwords, TOTP, cookies, Razorpay signatures, mobile, DOB, Aadhaar/ABHA); all state-changing Portal, Booking, DPDP, Staff Auth, Payment, Reconciliation, and HMS `WEBSITE_BFF` reads (`X-Portal-User-Assertion`) write to immutable audit tables. Prometheus DLQ metrics exposed on `/api/v1/health/metrics`. |
| **A10: Server-Side Request Forgery (SSRF)** | **Verified.** Zero user-supplied URLs passed to server `fetch()`. All outbound URLs come strictly from server env/config (`HMS_API_BASE_URL`, `CMS_URL`, `https://api.razorpay.com`, `https://api.daily.co`, `https://control.msg91.com`, `MEILI_HOST`), with `assertSafeHmsId` validating dynamic path segments. |

---

## 3. Security Configuration Review (CSP, CORS, Cookies, CSRF, Rate Limits)

- **CSP (`apps/web/next.config.ts`)**: `default-src 'self'`, scripts restricted to `'self' 'unsafe-inline' https://checkout.razorpay.com`, frames restricted to `https://api.razorpay.com https://checkout.razorpay.com`, `object-src 'none'`. (`'unsafe-inline'` is currently required by Next.js/Razorpay script bootstrapping; move to nonce-based CSP if strict script hashes are required.)
- **CORS (`apps/api/src/common/security/http-security.config.ts`)**: In `NODE_ENV=production`, only origins listed in `WEB_ORIGIN` are allowed (`credentials: true`); non-listed origins throw and are rejected.
- **Cookies**: Portal (`access_token`, `refresh_token`, `csrf_token`) and Staff (`staff_access_token`, `staff_refresh_token`, `staff_csrf_token`) use distinct cookie names; auth cookies are `httpOnly: true`, `SameSite: 'lax'`, `Secure: true` in `NODE_ENV=production`.
- **CSRF**: `PortalCsrfGuard` and `StaffCsrfGuard` enforce timing-safe double-submit `x-csrf-token` header checks on all mutating routes authenticated via cookies. Webhooks (`/public/cms-webhook`, `/payments/webhooks/razorpay`) verify raw-body HMAC signatures and never rely on ambient session cookies.
- **Rate Limits**: Global Throttler (`100/60s`), tighter limits on public enquiries (`5/60s`), OTP requests (per-mobile + per-IP cooldown), staff login/2FA (`5/60s` + account lockout), and HMS `WEBSITE_BFF` (`120/min` overall, `15/min` lookup, `30/min` distinct `patientId`s).

---

## 4. Dependency, Secret & Container Scan Results & Accepted Risks

### Secret Scan (`gitleaks detect --log-opts="--all"`)
- **`hospital-website` (full history):** `0` leaks found (`exit 0`).
- **`Hospital-Management-System` (61 commits full history):** `4` synthetic dummy test constants flagged in [startup-security.spec.ts](file:///Users/ankityadav/Desktop/Hospital-Management-System/apps/api/src/common/utils/startup-security.spec.ts#L10-L13) (`'a1b2c3d4...'`, `'z9y8x7w6...'`, `'0123456789abcdef...'`, `'fedcba9876543210...'`) used intentionally to verify secret-length validation. **0 real credentials detected.**

### Dependency Audit (`pnpm audit`)
- **`hospital-website`**: Overrides reduced advisories from `85` (`7 low, 37 moderate, 38 high, 3 critical`) -> **`50`** (`4 low, 24 moderate, 19 high, 3 critical`).
  - **Accepted Risk / Deferred Upstream Items:**
    1. `next@15.4.11` (33 advisories including Image Optimizer / RSC / cache DoS): Pinned by `@payloadcms/next@3.94.2` peerDependency (`>=15.4.11 <15.5.0 || >=16.4.5 <17.0.0`). Mitigated at perimeter by Cloudflare WAF rules, disabling unrestricted remote image domains (`images.remotePatterns` restricted to trusted host only), and keeping Payload CMS internal behind VPN/WAF; upgrade Payload + Next to `>=16.4.5` in a dedicated framework bump.
    2. Build/CLI-only advisories (`esbuild`, `glob`, `webpack`, `minimatch`, `zod`, `effect`, `deepmerge-ts` inside `@nestjs/cli` / `prisma` / `jest` / `drizzle-kit`): not reachable from runtime HTTP handlers.
    3. `sharp`, `file-type`, `@nestjs/core` (`<=11.1.17` minor path edge cases): scheduled for next major framework alignment; `sharp` image processing runs only for authenticated CMS media uploads.
- **`Hospital-Management-System`**: `11` advisories (`6 moderate, 4 high, 1 critical`) — **all 11** are in build/test CLI dependencies (`prisma@6` `deepmerge-ts`/`effect`, `jest` `cross-spawn`/`glob`, `@nestjs/cli` `terser`/`glob`/`minimatch`). Runtime API handlers use pinned Express overrides (`body-parser@1.20.9`, `qs@^6.17.1`, `multer@^2.5.0`, `lodash@^4.18.1`, `js-yaml@^4.3.2`).

### Container Scanning (`Trivy`)
- Local `trivy` binary is absent on this Mac; automated `trivy` filesystem & container image scanning is configured in [.github/workflows/ci.yml](file:///Users/ankityadav/Desktop/hospital-website/.github/workflows/ci.yml).

---

## 5. Threat Model — BFF-to-HMS Boundary & Payment Flow

### Architecture Trust Boundaries
1. **Untrusted Internet <-> Cloudflare WAF <-> Next.js (`apps/web`) & BFF (`apps/api`)**
   - *Threats:* Credential stuffing / OTP SMS bombing, CSRF, XSS via CMS rich text/JSON-LD, IDOR on `patientId`/`invoiceId`/`attachmentId`, privilege escalation between Patient & Staff sessions.
   - *Mitigations:* Turnstile CAPTCHA + OTP cooldown/lockout + throttling; httpOnly `SameSite=Lax` cookies + `x-csrf-token`; distinct JWT secrets/audiences/cookies for Portal vs Staff; AES-256-GCM TOTP 2FA + step replay guard; `PatientOwnershipGuard` verified against `PatientLink`; `serializeSafeJsonLd`.
2. **Website BFF <-> HMS (`Hospital-Management-System` on Private VPC / Allowlisted IP)**
   - *Threats:* Compromised BFF harvesting whole-hospital EMR via enumeration; lateral movement into clinical write endpoints; untracked portal reads inside HMS audit trail.
   - *Mitigations:* Dedicated `WEBSITE_BFF` least-privilege role (blocked from `/patients`, `/patients/:id`, clinical chart writes, billing finalize/refund/cancel); `BFF_ALLOWED_IPS` allowlist; per-account rate limit (`120/min`) + lookup limit (`15/min`) + distinct `patientId` cap (`30/min`); signed `X-Portal-User-Assertion` HMAC header logged by HMS `AuditInterceptor`; BFF `ExistingHmsAdapter` never caches PHI in Redis (`visits`, `prescriptions`, `labs`, `radiology`, `invoices`) and opens a circuit breaker on sustained upstream failures.
3. **Razorpay Checkout & Webhooks <-> BFF Payments <-> HMS Billing Ledger**
   - *Threats:* Client amount tampering; double payment via concurrent clicks/retries; forged client checkout verification marking unpaid order `CAPTURED`; forged or replayed Razorpay webhooks; lost HMS write-back when HMS restarts; unauthorized or single-actor high-value refund; secret rotation outage.
   - *Mitigations:* BFF reads invoice balance strictly from HMS (`balanceAmountInr`); enforces partial-pay flag and `Idempotency-Key` (`422` on mismatch, `409 OPEN_ORDER_EXISTS` on concurrent open order, auto-releasing expired `openExpiresAt <= now` orders); checkout callback only reaches `VERIFYING`; raw-body HMAC verification supporting dual active/previous webhook secrets (`RAZORPAY_WEBHOOK_SECRET_PREVIOUS`) + DB event deduplication; BullMQ durable queue (`hms-payment-writeback`, `Idempotency-Key: rzp:<paymentId>`) -> DLQ + Prometheus alert + scheduled reconciliation; refunds require fresh replay-protected 2FA step-up + second-person `FINANCE`/`ADMIN` maker-checker approval above threshold (`REFUND_DUAL_CONTROL_THRESHOLD_PAISE`).
