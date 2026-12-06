# Load & Concurrency Race Test Report (`k6`)

> **Environment Disclaimer:** All measurements below were captured **locally on developer hardware** using synthetic test data, `OTP_SANDBOX_MODE=true`, `SEARCH_MODE=memory`, and dev databases (`hms_db` and `website_db`). These numbers represent local single-host baselines only and are **not** production capacity guarantees.

---

## Test Hardware & Environment

- **Host:** Apple M1 (`arm64`), 8 CPU cores, 8 GiB RAM (`8,589,934,592` bytes)
- **OS:** macOS (native Homebrew PostgreSQL 16 + native Redis 7; zero Docker overhead)
- **Topology:** Live HMS (`apps/api` `:4000`) + Website BFF (`apps/api` `:4100`, `HMS_ADAPTER_MODE=existing`) + Payload CMS (`:3200`) + Next.js Web (`:3100`)

---

## 1. Concurrent Booking Race (`infra/load-tests/booking-race.js`)

- **Scenario A (`bff_slot_lock_race`):** 25 concurrent VUs racing `POST /api/v1/bookings/locks` on one slot (`2027-04-08`).
- **Scenario B (`hms_appointment_db_race`):** 25 concurrent VUs racing live HMS `POST /api/v1/appointments` on one slot (`2027-04-15`) after fixing Prisma interactive `$transaction` timeout (`maxWait: 15000, timeout: 20000`) discovered on initial contention run.
- **Results:**
  - Redis slot lock winners / conflicts: **1 win (`201`) / 24 conflicts (`409`)**
  - HMS appointment winners / conflicts: **1 win (`201`) / 24 conflicts (`409`)**
  - Unexpected `5xx` responses: **0** (`http_req_failed: 0.00%` out of 54 requests)
  - Latency: **`avg = 106.08ms`**, **`p(95) = 184.93ms`** (`max = 193.78ms`)
  - **Direct `hms_db` verification (`psql` query):**
    `SELECT COUNT(*) FROM appointments WHERE reason = 'k6 concurrency race test (auto-cleaned)' AND status != 'CANCELLED';` -> **`1`** row (**0 double bookings**). Test rows were cleaned up automatically afterwards.

---

## 2. Public Pages & Search Under Load (`infra/load-tests/public-and-search.js`)

- **Public Web Pages (`20 VUs`, `10s`, routes `/en`, `/en/departments`, `/en/doctors`, `/hi`)**:
  - Throughput: `1,683 req/s` (`16,852` total requests combined)
  - `p(95)` latency: **`21.12ms`** (`avg = 11.88ms`, `max = 109.38ms`)
  - Error rate: **`0.00%`**
- **BFF Catalog & Search (`5 VUs`, `80 shared iterations` staying inside per-IP `100/60s` ThrottlerGuard; `SEARCH_MODE=memory`)**:
  - `p(95)` latency: **`102.61ms`** (`avg = 10.73ms`, `max = 188.60ms`)
  - Error rate: **`0.00%`**

---

## 3. OTP Endpoints Under Abuse (`infra/load-tests/otp-abuse.js`)

- **Workload:** `10 VUs` continuously hammering `/api/v1/bookings/otp/request` + brute-forcing `/api/v1/auth/otp/verify` against `+919900088888` for `8s` (`53,506` total HTTP requests).
- **Results:**
  - Throttled / rejected / locked (`429` / `423` / `401`): **`53,501`**
  - Invalid OTPs accepted (`200`/`201`): **`0`**
  - Unexpected `5xx` errors: **`0`** (`http_req_failed: 0.00%`)
  - `p(95)` latency: **`2.61ms`**
