# Build the admin SPA, then bake it into a Caddy image that also reverse-proxies
# /api and /media to the server container (see Caddyfile).
FROM node:22-alpine AS builder
RUN corepack enable
WORKDIR /app

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/shared/package.json packages/shared/
COPY packages/admin/package.json packages/admin/
RUN pnpm install --frozen-lockfile

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/admin packages/admin
RUN pnpm --filter @agentcms/shared build && pnpm --filter @agentcms/admin build

FROM caddy:2-alpine AS runtime
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=builder /app/packages/admin/dist /srv
EXPOSE 80 443
