# Multi-stage build for @agentcms/server in a pnpm workspace.
# Runtime layout preserves packages/server nesting + repo-root drizzle/ so the
# migrate script's relative path (dist/db -> ../../../../drizzle) resolves.
FROM node:22-alpine AS builder
RUN corepack enable
WORKDIR /app

# Manifests first for layer-cached installs.
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
RUN pnpm install --frozen-lockfile

# Sources + build shared then server.
COPY tsconfig.base.json ./
COPY drizzle ./drizzle
COPY packages/shared packages/shared
COPY packages/server packages/server
RUN pnpm --filter @agentcms/shared build && pnpm --filter @agentcms/server build

# Isolated production bundle (resolves workspace:* + prunes dev deps).
RUN pnpm --filter @agentcms/server --prod --legacy deploy /opt/server

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
# Preserve nesting: server at /app/packages/server, drizzle at /app/drizzle.
COPY --from=builder /opt/server ./packages/server
COPY --from=builder /app/drizzle ./drizzle
WORKDIR /app/packages/server
EXPOSE 3000
CMD ["node", "dist/index.js"]
