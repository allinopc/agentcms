# AgentCMS

> [中文](README.md) | **English**

**No coding or ops skills needed.** Rent a server, then deploy by copy-pasting
commands while an AI walks you through it; day to day, just open a browser and
click to manage content across many sites. Built for no-code users, solo
developers, and anyone who wants AI agents to maintain content automatically.

An Agent-Ready Headless CMS: one backend manages multiple sites, with built-in
users/membership, payments & orders, content access control, and an API / MCP
content interface for external AI agents (authorized per API-key scope).

Content follows a **draft → submit for review → human approval → publish**
workflow. By default an agent can only read content, create/edit drafts, upload
media, submit for review, and read version history. **Publish** and **delete**
are available only when the API key's scope explicitly grants `publish` /
`delete_content` (an owner decision — see `AgentAllowedAction` in
`@agentcms/shared`); a key without them cannot publish or delete. Agents can
**never** touch users, members, orders, or payments. Every agent action is
audit-logged.

## Features

- **Multi-site** — one backend instance serves many sites, isolated by a
  PostgreSQL `tenant_id` column.
- **Content models** — model fields are defined dynamically as JSONB; supports
  categories and tags.
- **Content access control** — public / login-required / member-only / specific
  plan / paid / password-protected.
- **Users & membership** — frontend user registration/login, membership plans,
  orders.
- **Payments** — manual confirmation, Alipay, Stripe, Allinpay "Shouyinbao"
  (SYB H5 checkout); gateway credentials are configured per-site and encrypted
  at rest (AES-256-GCM).
- **RBAC** — super admin, site admin, editor, author, customer service, agent.
- **Agent / MCP interface** — external agents operate content via an API key
  (scope-gated: read / draft / submit-review / versions / media, optionally
  publish & delete); a standard MCP server is also exposed for AI tools.
- **Review & audit** — content review flow, version history, operation logs.
- **Media storage** — local disk or Cloudflare R2 (S3-compatible), auto-switched.

## Tech Stack

| Layer | Tech |
| --- | --- |
| Runtime | Node.js (>=20) + TypeScript, full-stack |
| Backend | Hono, Drizzle ORM, PostgreSQL, Redis, BullMQ |
| Frontend (admin) | React 18 + Vite, Ant Design 5, Zustand, TanStack Query, React Router v6 |
| Auth | Custom JWT + refresh token |
| Storage | Cloudflare R2 (S3-compatible), falls back to local disk when unconfigured |
| Payments | Alipay SDK, Stripe SDK, Allinpay SYB, manual channel; gateway credentials encrypted per-site |
| MCP | `@modelcontextprotocol/sdk` |
| Email | Nodemailer; SMTP is configured per-site in the admin UI, falls back to console when unconfigured |
| Logging | Pino (structured JSON) |
| Deploy | Docker Compose + Caddy (reverse proxy, auto-HTTPS) |
| i18n | react-i18next (admin UI); content carries a locale field; time stored in UTC |

## Architecture

A pnpm-workspace monorepo (no Turborepo/Nx), three packages:

```
agentcms/
├── packages/
│   ├── server/          # Hono backend: REST API + MCP server + Drizzle models/services
│   ├── admin/           # React admin (Vite + Ant Design 5)
│   └── shared/          # Cross-package TypeScript types & constants (API contract, enums, permissions)
├── drizzle/             # Database migrations
├── docker-compose.yml       # Local dev: PostgreSQL + Redis
├── docker-compose.prod.yml  # Production: Postgres + Redis + server + Caddy
└── package.json         # pnpm workspace root
```

Cross-package types live in `packages/shared`; both server and admin import from
`@agentcms/shared`.

## API Layers

All endpoints are RESTful JSON with a uniform response envelope (no GraphQL).

| Layer | Prefix | Auth | Purpose |
| --- | --- | --- | --- |
| Public API | `/api/public` | none / optional JWT | Frontend site consumption, access decisions |
| Admin API | `/api/admin` | JWT | Backend management |
| Agent API | `/api/agent` | API key | External agent content operations |
| MCP Interface | `/api/mcp` | MCP protocol | Standard MCP server (AI-tool integration) |

Health probes: `GET /healthz` (liveness), `GET /readyz` (readiness — checks
PostgreSQL + Redis, returns 503 when unavailable). Payment callbacks:
`/api/payment/webhook/*`.

## Quick Start (development)

Prerequisites: Node.js >= 20, pnpm >= 9, Docker.

```bash
# 1. Install dependencies
pnpm install

# 2. Prepare env vars
cp .env.example .env        # dev defaults work out of the box

# 3. Start local infrastructure (PostgreSQL + Redis)
docker-compose up -d

# 4. Run migrations
pnpm --filter server db:migrate

# 5. Seed baseline data (default site + super admin)
pnpm --filter server db:seed

# 6. Start backend and admin (two terminals)
pnpm --filter server dev    # backend → http://localhost:3000
pnpm --filter admin dev     # admin   → http://localhost:5173 (API proxied)
```

Dev seed default account (development only): super admin `admin@agentcms.local`
/ `admin12345`. **Production refuses this default password** — see Security below.

Common commands:

```bash
pnpm --filter server db:generate   # generate Drizzle migrations
pnpm --filter server db:studio     # Drizzle Studio (DB browser)
pnpm build                         # build all packages (pnpm -r build)
pnpm lint                          # ESLint
pnpm format                        # Prettier write
```

## Production Deployment

### One-shot install (recommended)

`install.sh` is built for operators who don't want to touch command-line
details: it asks only a few questions (super-admin email/password, site domain,
payment callback URL, optional CORS), **auto-generates every secret** (Postgres
/ Redis passwords, JWT / refresh / API-key secrets, AES encryption key), writes
a clean production `.env`, builds and starts the whole stack, and seeds the
first super admin.

```bash
# On a server with Docker + Docker Compose, after cloning this repo:
./install.sh
```

When it finishes, open the domain you entered and log in. **Payments and email
are not configured here** — after logging in, set them per-site under
Settings → Payment / Site Settings (credentials are encrypted at rest, see below).

> If a `.env` already exists, the installer backs it up to `.env.bak.<timestamp>`
> before overwriting — nothing is silently lost.
> To preview the generated `.env` without starting anything: `./install.sh --print-env`.

### Manual deployment (advanced)

For a custom setup, use `docker-compose.prod.yml` directly: it includes Postgres,
Redis (internal network, password-enforced, no published port), server (runs
migrations on start, then listens), and Caddy (admin SPA host + reverse proxy +
auto-HTTPS). Only Caddy publishes ports 80/443.

```bash
cp .env.example .env        # fill production secrets + SITE_ADDRESS (or use install.sh)
docker compose -f docker-compose.prod.yml up -d --build
```

### Environment variables

> With `install.sh`, all of these secrets are **auto-generated** — you never
> hand-write them. This table is for manual deploys and troubleshooting.

Variables marked `${VAR:?}` in `docker-compose.prod.yml` are **required**;
startup fails if unset.

| Variable | Description | Required |
| --- | --- | --- |
| `POSTGRES_PASSWORD` | PostgreSQL password | yes |
| `POSTGRES_USER` | PostgreSQL user (default `agentcms`) | no |
| `POSTGRES_DB` | Database name (default `agentcms`) | no |
| `REDIS_PASSWORD` | Redis password (enforced in production) | yes |
| `JWT_SECRET` | Access-token signing secret (≥ 32 chars in prod) | yes |
| `REFRESH_TOKEN_SECRET` | Refresh-token signing secret (≥ 32 chars in prod) | yes |
| `API_KEY_SALT` | Agent API-key hash salt (≥ 32 chars in prod) | yes |
| `APP_ENCRYPTION_KEY` | 32-byte key (hex or base64) for AES-256-GCM encryption of at-rest credentials (per-site payment / SMTP); required to use those features | yes |
| `SEED_SUPER_ADMIN_PASSWORD` | Production seed super-admin password (≥ 12 chars), required when running `db:seed` | when seeding |
| `SEED_SUPER_ADMIN_EMAIL` | Production seed super-admin email | no |
| `SITE_ADDRESS` | Caddy site address; a real domain enables auto-HTTPS, `:80` for local/staging (default `:80`) | no |
| `CORS_ORIGINS` | Allowed CORS origins, comma-separated; default `*`, set an explicit allowlist in prod | no |
| `AUTH_RATE_LIMIT_MAX` | Login/credential-endpoint requests per IP per minute (brute-force cap); default 10, raise only for trusted environments like an E2E backend | no |
| `PAYMENT_BASE_URL` | Public URL of this backend for building payment-callback URLs; must be reachable by gateways | no |

> **All credentials are configured in the admin UI, never via env**: payment
> credentials (Stripe / Alipay / Allinpay) and per-site SMTP are entered in the
> admin UI and stored AES-256-GCM-encrypted (`tenant_*_configs` tables) using
> `APP_ENCRYPTION_KEY`. **There are no SMTP / payment env variables.** When a
> site has no SMTP configured, verification/reset mail is logged to the console
> (never silently dropped). This product targets non-technical operators, so
> credentials always go through the admin UI rather than environment variables.

Inside the server container, `DATABASE_URL` and `REDIS_URL` are assembled from
the variables above; `MEDIA_STORAGE_DIR` is fixed at `/data/media` (a persistent
volume).

## Testing

Tests use Vitest 2 and live next to source (`*.test.ts(x)`).

```bash
pnpm test                                    # all packages
pnpm --filter @agentcms/server test          # server only
pnpm --filter @agentcms/admin test           # admin only
pnpm --filter @agentcms/admin test:e2e       # admin Playwright E2E
```

Integration-test constraints:

- A **real PostgreSQL** is required. Under `NODE_ENV=test` the server reads
  `TEST_DATABASE_URL`, which **must contain the substring `test`** (a config-layer
  guard against connecting to a dev/prod DB).
- Run migrations first: `NODE_ENV=test pnpm --filter @agentcms/server db:migrate`.
- The server's `vitest.config.ts` disables file parallelism (`fileParallelism:false`
  + `singleFork`): integration tests share one test DB and run serially to avoid
  cross-file truncation races.

Real-browser E2E (Playwright, real Chromium clicking through every admin page)
needs a running backend. The simplest way is an isolated production-image stack
(sharing nothing with dev/prod data):

```bash
# 1. Bring up the isolated stack (project agentcms-e2e, server on host :3030)
docker compose -p agentcms-e2e --env-file .env.e2e \
  -f docker-compose.prod.yml -f docker-compose.e2e.yml up -d

# 2. Seed an admin with known credentials (see SEED_SUPER_ADMIN_* in .env.e2e)
docker exec agentcms-e2e-server-1 sh -c 'cd /app/packages/server && node dist/db/seed/index.js'

# 3. Run Playwright against that backend
pnpm --filter @agentcms/admin test:e2e:install        # one-time: install Chromium
VITE_API_PROXY_TARGET=http://127.0.0.1:3030 \
  E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... \
  pnpm --filter @agentcms/admin test:e2e

# 4. Tear down when done (removes volumes too)
docker compose -p agentcms-e2e -f docker-compose.prod.yml -f docker-compose.e2e.yml down -v
```

## Security

- Production secrets (`JWT_SECRET`, `REFRESH_TOKEN_SECRET`, `API_KEY_SALT`) must
  be ≥ 32-char random values; enforced by the config layer under `NODE_ENV=production`.
- Never use the dev default weak password: production `db:seed` requires
  `SEED_SUPER_ADMIN_PASSWORD` ≥ 12 chars or refuses to run.
- Redis is password-enforced, internal-only, and never publishes a port in prod.
- Email (verification, password reset) uses **per-site SMTP configured in the
  admin UI** — no SMTP env vars; unconfigured sites log mail to the console.
- `APP_ENCRYPTION_KEY` (32-byte, AES-256-GCM) is required to store encrypted
  per-site payment / SMTP credentials; the prod compose marks it required.
- Set an explicit `CORS_ORIGINS` allowlist in production; don't keep the default `*`.
- Never commit `.env`; commit only `.env.example`.

## License

Licensed under **[AGPL-3.0-only](LICENSE)** © 2026 hechenzhou.

> AGPL-3.0 in short: anyone who modifies this software and offers it as a network
> service (SaaS) must make the complete modified source available to its users.

## Business & Commercial

Personal use, study, and internal deployment are free under AGPL-3.0. For the
following, email **335509995@qq.com**:

- **Commercial license** — use in a closed-source product, or without AGPL's
  copyleft obligations; a commercial license waives the AGPL terms.
- **Support / deployment** — paid help with install, go-live, and operations, or
  managed private deployment.
- **Custom development** — feature work and third-party integrations (payments,
  SMS, third-party login, etc.).
- **OEM / white-label** — rebranded distribution and resale.
- **Hosted (SaaS) partnership** — channel/reseller arrangements once the hosted
  edition is available.

## Contributing & Security

- Contribution guide: [CONTRIBUTING.md](CONTRIBUTING.md).
- Report security vulnerabilities privately per [SECURITY.md](SECURITY.md) —
  do **not** open a public issue.

---

> Design docs and admin UI text are in Chinese; code, comments, commit messages,
> and API responses are in English.
