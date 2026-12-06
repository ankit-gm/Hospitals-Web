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
RUN pnpm install --frozen-lockfile --filter @hospital-website/web...

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=deps /app/apps/web/node_modules ./apps/web/node_modules
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json turbo.json ./
COPY packages/shared ./packages/shared
COPY apps/web ./apps/web

ARG NEXT_PUBLIC_BFF_URL=http://localhost:4100/api/v1
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3100
ENV NEXT_PUBLIC_BFF_URL=$NEXT_PUBLIC_BFF_URL
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
ENV NEXT_TELEMETRY_DISABLED=1

RUN pnpm --filter @hospital-website/shared build \
  && pnpm --filter @hospital-website/web build

FROM node:22-alpine AS runner
RUN apk update && apk upgrade --no-cache && apk add --no-cache wget \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
  && addgroup -g 1001 -S appgroup \
  && adduser -u 1001 -S nextjs -G appgroup

WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3100
ENV HOSTNAME=0.0.0.0

COPY --from=build --chown=nextjs:appgroup /app/apps/web/.next/standalone ./
COPY --from=build --chown=nextjs:appgroup /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=nextjs:appgroup /app/apps/web/public ./apps/web/public

USER nextjs
EXPOSE 3100

HEALTHCHECK --interval=15s --timeout=5s --start-period=25s --retries=5 \
  CMD wget -qO- http://127.0.0.1:3100/en || exit 1

CMD ["node", "apps/web/server.js"]
