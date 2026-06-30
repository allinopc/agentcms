import { describe, it, expect } from 'vitest';
import { createApp } from './app.js';
import { REQUEST_ID_HEADER } from './http/context.js';
import type { ReadinessChecks } from './routes/health.js';

/** Readiness checks where each dependency can be toggled. */
function checks(databaseOk: boolean, redisOk: boolean): ReadinessChecks {
  return {
    database: async () => ({
      ok: databaseOk,
      detail: databaseOk ? undefined : 'db down',
    }),
    redis: async () => ({
      ok: redisOk,
      detail: redisOk ? undefined : 'redis down',
    }),
  };
}

describe('createApp — health and readiness', () => {
  it('GET /healthz returns 200 with status and timestamp', async () => {
    const app = createApp();
    const res = await app.request('/healthz');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.status).toBe('ok');
    expect(typeof body.data.timestamp).toBe('string');
    expect(body.data.version).toBeTruthy();
  });

  it('echoes a request id header on every response', async () => {
    const app = createApp();
    const res = await app.request('/healthz');
    expect(res.headers.get(REQUEST_ID_HEADER)).toBeTruthy();
  });

  it('honors an inbound request id for correlation', async () => {
    const app = createApp();
    const res = await app.request('/healthz', {
      headers: { [REQUEST_ID_HEADER]: 'trace-123' },
    });
    expect(res.headers.get(REQUEST_ID_HEADER)).toBe('trace-123');
  });

  it('GET /readyz returns 200 when all dependencies are available', async () => {
    const app = createApp({ readinessChecks: checks(true, true) });
    const res = await app.request('/readyz');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.status).toBe('ready');
    expect(body.data.dependencies.database.ok).toBe(true);
    expect(body.data.dependencies.redis.ok).toBe(true);
  });

  it('GET /readyz returns 503 with a clear error when a dependency is down', async () => {
    const app = createApp({ readinessChecks: checks(false, true) });
    const res = await app.request('/readyz');
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('internal_error');
    expect(body.error.details.database.length).toBeGreaterThan(0);
    expect(body.error.requestId).toBeTruthy();
  });

  it('treats a throwing dependency check as not-ready, not a 500', async () => {
    const app = createApp({
      readinessChecks: {
        database: async () => {
          throw new Error('connection refused');
        },
        redis: async () => ({ ok: true }),
      },
    });
    const res = await app.request('/readyz');
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error.details.database[0]).toContain('connection refused');
  });
});

describe('createApp — API route groups', () => {
  it.each([
    ['/api/admin/ping', 'admin'],
    ['/api/public/ping', 'public'],
    ['/api/agent/ping', 'agent'],
  ])('%s identifies the %s API', async (path, api) => {
    const app = createApp();
    const res = await app.request(path);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.data.api).toBe(api);
  });
});

describe('createApp — not found and errors', () => {
  it('returns a unified 404 envelope for unknown routes', async () => {
    const app = createApp();
    const res = await app.request('/nope/does-not-exist');
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('not_found');
    expect(body.error.requestId).toBeTruthy();
  });
});
