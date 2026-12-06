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
RUN pnpm install --frozen-lockfile --filter @hospital-website/api...

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=deps /app/apps/api/node_modules ./apps/api/node_modules
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json turbo.json ./
COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

RUN pnpm --filter @hospital-website/shared build \
  && pnpm --filter @hospital-website/api db:generate \
  && pnpm --filter @hospital-website/api build

FROM node:22-alpine AS runner
RUN apk update && apk upgrade --no-cache && apk add --no-cache wget openssl \
  && addgroup -g 1001 -S appgroup \
  && adduser -u 1001 -S nestjs -G appgroup

WORKDIR /app
ENV NODE_ENV=production
ENV BFF_PORT=4100

COPY --from=build --chown=nestjs:appgroup /app/node_modules ./node_modules
COPY --from=build --chown=nestjs:appgroup /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build --chown=nestjs:appgroup /app/packages/shared/dist ./packages/shared/dist
COPY --from=build --chown=nestjs:appgroup /app/apps/api/package.json ./apps/api/package.json
COPY --from=build --chown=nestjs:appgroup /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build --chown=nestjs:appgroup /app/apps/api/prisma ./apps/api/prisma
COPY --from=build --chown=nestjs:appgroup /app/apps/api/dist ./apps/api/dist

USER nestjs
WORKDIR /app/apps/api
EXPOSE 4100

HEALTHCHECK --interval=15s --timeout=5s --start-period=25s --retries=5 \
  CMD wget -qO- http://127.0.0.1:4100/api/v1/health || exit 1

CMD ["node", "dist/main.js"]
