# Docker, Full Compose Stack (`Meilisearch` + `MinIO`) & CI Verification Checklist

## Local vs CI Verification Status

| Component / Check | Verified Locally (this Mac)? | Verified in CI / Docker Host |
| :--- | :--- | :--- |
| Multi-stage non-root Dockerfiles (`api`, `cms`, `web`) | Authored; **not built locally** (`docker` CLI absent) | Built & scanned in `.github/workflows/ci.yml` (`docker-compose-e2e`) |
| `infra/docker-compose.yml` full stack | Syntax reviewed; **not run locally** (`docker` absent) | Brought up in CI (`postgres`, `redis`, `meilisearch`, `minio`, `cms`, `api`, `web`) |
| Trivy filesystem & container scans | **Not run locally** (`trivy` absent) | Executed in CI (`security-scans` & `docker-compose-e2e`) |
| `SEARCH_MODE=meilisearch` indexing & filterable attributes | Verified in unit test (`search.service.spec.ts` against stub HTTP server) | Verified live against `getmeili/meilisearch:v1.11` in CI |
| CMS webhook -> BFF re-index hook | Verified locally (`cms-fallback-and-security.spec.ts` + live CMS) | Executed inside full Compose stack in CI |
| Native Playwright E2E + `@axe-core/playwright` | **Verified locally** (27 + 2 E2E tests against live local processes) | Executed against containerized stack in CI |
| `gitleaks` & `pnpm audit` | **Verified locally** on full git history of both repos | Executed automatically on PR/push in CI |

---

## Commands to Run on Any Docker Host

```bash
cd /path/to/hospital-website

# 1. Validate compose configuration
docker compose -f infra/docker-compose.yml config

# 2. Build production images & start full stack with Meilisearch + MinIO
APP_NODE_ENV=test OTP_SANDBOX_MODE=true ALLOW_DEV_STAFF_SEED=true SEARCH_MODE=meilisearch \
  docker compose -f infra/docker-compose.yml up -d --build

# 3. Apply Prisma schema migrations & seed Payload CMS
docker compose -f infra/docker-compose.yml exec -T api pnpm exec prisma migrate deploy
docker compose -f infra/docker-compose.yml exec -T cms pnpm run seed

# 4. Verify health endpoints (API, CMS, Web, Meilisearch, MinIO)
curl -sf http://127.0.0.1:4100/api/v1/health
curl -sf http://127.0.0.1:3200/api/departments
curl -sf http://127.0.0.1:3100/en
curl -sf -H "Authorization: Bearer ${MEILI_MASTER_KEY:-meili_dev_master_key_change_me}" http://127.0.0.1:7700/health
curl -sf http://127.0.0.1:9000/minio/health/live

# 5. Test CMS-to-Meilisearch index sync & filtered query
curl -sf "http://127.0.0.1:4100/api/v1/public/search?q=cardiology&locale=en"

# 6. Run full Playwright + axe suite against the containerized stack
(cd apps/web && E2E_BASE_URL=http://127.0.0.1:3100 pnpm exec playwright test \
  navigation.spec.ts i18n.spec.ts search.spec.ts enquiry.spec.ts \
  booking.spec.ts portal.spec.ts payments.spec.ts accessibility.spec.ts)

# 7. Run Trivy scans
trivy fs . --severity HIGH,CRITICAL --ignore-unfixed
trivy image hospital-website-api:local --severity HIGH,CRITICAL --ignore-unfixed
trivy image hospital-website-web:local --severity HIGH,CRITICAL --ignore-unfixed
trivy image hospital-website-cms:local --severity HIGH,CRITICAL --ignore-unfixed

# 8. Tear down cleanly
docker compose -f infra/docker-compose.yml down -v
```
