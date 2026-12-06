# Hospital Website & Patient Portal Monorepo

Production-grade public hospital website, Payload CMS, Patient Portal, and NestJS BFF/Integration Layer designed to integrate with the existing HMS (`/Users/ankityadav/Desktop/Hospital-Management-System`).

> Source of truth for technical docs is `/docs`; the [GitHub Wiki](https://github.com/ankit-gm/Hospitals-Web/wiki) is an overview.

## Architecture & Stack

- **`apps/web` (port `3100`)**: Next.js 15 (App Router), TypeScript, Tailwind CSS, shadcn/ui, React Hook Form + Zod, TanStack Query, `en` + `hi` i18n (extensible to `mr` via translation files).
- **`apps/api` (port `4100`)**: NestJS BFF & HMS Integration Layer, OpenAPI/Swagger (`/api/docs`), Pino structured logging (PII/PHI redaction), BullMQ, `HmsAdapter` (`MockHmsAdapter` & `ExistingHmsAdapter`), Website-only PostgreSQL + Prisma (`PatientLink` includes nullable `abhaId` for post-Phase 6 ABDM integration).
- **`apps/cms` (port `3200`)**: Payload CMS 3.x (TypeScript + PostgreSQL) for doctors, departments, health packages, blogs, FAQs, and configurable hospital branding.
- **`packages/shared`**: Shared Zod schemas, Indian mobile/PIN/ABHA/INR validators, PII masking utilities, role/status enums, and i18n dictionaries.
- **`infra/docker-compose.yml`**: PostgreSQL 16 (port `5433`, `website_db` + `cms_db`), Redis 7 + AOF, Meilisearch, MinIO (S3-compatible with 1-day ephemeral expiry on `hospital-reports`), and optional Prometheus + Grafana (`--profile monitoring`).

## Quick Start (Local Development)

1. **Copy environment variables:**
   ```bash
   cp .env.example .env
   ```

2. **Start backing infrastructure (Postgres, Redis, Meilisearch, MinIO):**
   ```bash
   pnpm infra:up
   ```

3. **Install dependencies & generate Prisma Client:**
   ```bash
   pnpm install
   pnpm db:generate
   ```

4. **Push website database schema (once Postgres is running):**
   ```bash
   pnpm db:push
   ```

5. **Run lint, typecheck, tests, and build:**
   ```bash
   pnpm lint
   pnpm typecheck
   pnpm test
   pnpm build
   ```

6. **Start all apps in development mode:**
   ```bash
   pnpm dev
   ```
   - Public Website: `http://localhost:3100`
   - BFF Swagger Docs: `http://localhost:4100/api/docs`
   - BFF Health Check: `http://localhost:4100/api/v1/health`
   - Payload CMS Admin: `http://localhost:3200/admin`
   - MinIO Console: `http://localhost:9001`

## Phased Build Status

- **Phase 1**: Architecture, Data Flows, ER Diagram & OpenAPI 3.1 contract — **Complete**
- **Phase 2**: Monorepo scaffold (`pnpm` + Turborepo, Docker Compose, shared package, Prisma schema, CI skeleton) — **Complete**
- **Phase 3–6**: Public website + CMS integration, HMS `DoctorSchedule` + `Idempotency-Key` + booking, Patient Portal + Razorpay + Teleconsultation, Notifications + DPDP workflows + Security hardening + E2E — **Pending approval**
