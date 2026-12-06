# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@11.8.0 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/cms/package.json ./apps/cms/
COPY apps/web/package.json ./apps/web/
RUN pnpm install --frozen-lockfile --filter @hospital-website/cms...

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=deps /app/apps/cms/node_modules ./apps/cms/node_modules
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json turbo.json ./
COPY packages/shared ./packages/shared
COPY apps/cms ./apps/cms

ENV NEXT_TELEMETRY_DISABLED=1
ARG PAYLOAD_SECRET=ci-build-placeholder-secret
ARG CMS_DATABASE_URL=postgresql://hospital_admin:hospital_dev_pass@localhost:5433/cms_db
ENV PAYLOAD_SECRET=$PAYLOAD_SECRET
ENV CMS_DATABASE_URL=$CMS_DATABASE_URL

RUN pnpm --filter @hospital-website/shared build \
  && pnpm --filter @hospital-website/cms build

FROM node:22-alpine AS runner
RUN apk update && apk upgrade --no-cache && apk add --no-cache wget \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
  && addgroup -g 1001 -S appgroup \
  && adduser -u 1001 -S payloadcms -G appgroup

WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3200
ENV HOSTNAME=0.0.0.0

COPY --from=build --chown=payloadcms:appgroup /app/apps/cms/.next/standalone ./
COPY --from=build --chown=payloadcms:appgroup /app/apps/cms/.next/static ./apps/cms/.next/static

USER payloadcms
EXPOSE 3200

HEALTHCHECK --interval=15s --timeout=5s --start-period=25s --retries=5 \
  CMD wget -qO- http://127.0.0.1:3200/api/departments || exit 1

CMD ["node", "apps/cms/server.js"]
