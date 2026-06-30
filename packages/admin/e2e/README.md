# E2E tests (Playwright)

End-to-end smoke tests for the admin SPA against a live backend.

## Prerequisites (docker test stack)

Bring up an isolated Postgres + Redis, migrate, and seed, then start the server:

```bash
# from repo root — isolated test DB (name contains "test")
docker compose up -d postgres redis

# migrate + seed the test database
DATABASE_URL=postgres://agentcms:agentcms@localhost:5432/agentcms_test \
  pnpm --filter @agentcms/server db:migrate
DATABASE_URL=postgres://agentcms:agentcms@localhost:5432/agentcms_test \
  pnpm --filter @agentcms/server db:seed

# start the server on :3000 against the test DB
DATABASE_URL=postgres://agentcms:agentcms@localhost:5432/agentcms_test \
  REDIS_URL=redis://localhost:6379 \
  JWT_SECRET=test-jwt REFRESH_TOKEN_SECRET=test-refresh API_KEY_SALT=test-salt \
  pnpm --filter @agentcms/server dev
```

## Run

```bash
pnpm --filter @agentcms/admin test:e2e:install   # one-time: browser binary
pnpm --filter @agentcms/admin test:e2e
```

Playwright starts the admin Vite dev server (proxies `/api` → `:3000`).
Override the target with `E2E_BASE_URL` to test a prebuilt/preview deployment;
override credentials with `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD`.

## Default seed credentials

- super admin: `admin@agentcms.local` / `admin12345`
