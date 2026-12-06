# Production Dependency & Container Security Exceptions

CI enforces hard failure gates in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml):
- `pnpm audit --prod --audit-level=high --json` via `node scripts/ci-audit-gate.mjs`
- Trivy filesystem (`fs`) and container image (`api`, `cms`, `web`) scans (`severity: HIGH,CRITICAL`, `ignore-unfixed: true`) via `node scripts/ci-trivy-gate.mjs`

Every exception below is machine-read from [`docs/SECURITY_EXCEPTIONS.json`](./SECURITY_EXCEPTIONS.json) and **automatically fails CI** if expired or missing. Unlisted `HIGH`/`CRITICAL` findings immediately fail the build.

## Remediated Before CI Release
The following `HIGH`/`CRITICAL` findings present during initial auditing were fixed directly in [`package.json`](../package.json), app manifests, [`pnpm-workspace.yaml`](../pnpm-workspace.yaml), and [`apps/api/Dockerfile`](../apps/api/Dockerfile):
- **`next` `15.4.11` → `16.5.0`** (15 advisories resolved, including CRITICAL `CVE-2026-75604` / `GHSA-p293-qw3h-jr36`, `GHSA-2xp9-vwfh-vxw4`, `GHSA-2464-fhr4-w9xw`, and 12 HIGH advisories)
- **`sharp` `0.33.5` → `0.35.6`** (3 HIGH advisories resolved via dependency bump + `pnpm-workspace.yaml` override)
- **`effect` `3.21.0` → `3.22.6`** (HIGH `CVE-2026-121707` / `GHSA-7589-6fvf-x4pw` resolved via `pnpm-workspace.yaml` override and removed from `api` runtime image)
- **`npm`/`corepack` CLI + Prisma CLI (`@prisma/config`, `prisma`, `deepmerge-ts`)** stripped from production container runtime images (`apps/api/Dockerfile`, `apps/cms/Dockerfile`, `apps/web/Dockerfile`)

## Active Time-Bound Exceptions (2 Total)

| Package | Advisory / CVE | Severity | Owner | Reason & Compensating Controls | Expires |
|---|---|---|---|---|---|
| `deepmerge-ts` | `GHSA-ggr8-5vv4-36mx` / `CVE-2026-40345` | High | `@ankit-gm` | Transitive dependency of `@prisma/config@6.19.3` (CLI-only, requires Prisma 7 major upgrade). Never executed in API runtime and stripped from `apps/api` production Docker image. | `2027-03-06` |
| `zod` | `GHSA-mrhx-c7xc-m3w5` | High | `@ankit-gm` | Pinned on `zod@3.25.76` across `@hospital-website/shared`, API, and web forms; patched only in breaking `zod >= 4.6.6`. Strictly typed JSON schemas reject unknown prototype keys (`strictObject` / DTO validation). | `2027-03-06` |
