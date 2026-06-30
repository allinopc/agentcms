# Contributing to AgentCMS

Thanks for your interest in contributing! AgentCMS is an Agent-Ready headless
CMS built with TypeScript, Hono, Drizzle, and React.

## Getting Started

```bash
pnpm install
docker compose up -d           # PostgreSQL + Redis
cp .env.example .env           # dev defaults work out of the box
pnpm --filter @agentcms/server db:migrate
pnpm --filter @agentcms/server db:seed
pnpm --filter server dev       # backend  → http://localhost:3000
pnpm --filter admin dev        # admin UI → http://localhost:5173
```

See [README.md](README.md) for the full command reference.

## Before You Open a PR

> **Contributor License Agreement:** AgentCMS is dual-licensed (AGPL-3.0 +
> commercial), so all contributions require agreeing to the [CLA](CLA.md). State
> your agreement in your first PR (see CLA.md for the exact wording).

- **Tests pass.** Integration tests need a real Postgres whose `TEST_DATABASE_URL`
  contains the substring `test`. Run `NODE_ENV=test pnpm --filter @agentcms/server db:migrate`
  first, then `pnpm test`.
- **Lint clean.** `pnpm lint` (and `pnpm format` to auto-format).
- **New behavior has a test.** We aim for meaningful coverage, not a number.
- **Commits follow Conventional Commits** — `feat:`, `fix:`, `refactor:`,
  `docs:`, `test:`, `chore:`, `perf:`, `ci:`.

## Code Style

- TypeScript everywhere; code, comments, and commit messages in English.
- Design docs and admin UI text are in Chinese.
- Small, focused files (≤ 800 lines). Pure functions + factories for services.
- Services consume each other by importing the `*-service.ts` file directly,
  not through a barrel.

## Architecture

This is a pnpm-workspace monorepo (`packages/server`, `packages/admin`,
`packages/shared`). Key constraints:

- Multi-tenant by `tenant_id` column; never leak across tenants.
- Agents/MCP can manage drafts and (when scoped) publish/delete, but never
  touch users, members, orders, or payments.
- Time is stored in UTC; the frontend converts per user timezone.

## Reporting Bugs & Security Issues

- Functional bugs: open a GitHub issue with reproduction steps.
- Security vulnerabilities: see [SECURITY.md](SECURITY.md) — **do not** file a
  public issue.
