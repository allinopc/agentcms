/**
 * Public (frontend user) auth route tests (Task 9.3).
 *
 * Covers login success/failure (wrong password, disabled, unknown user,
 * unknown site), refresh-token rotation (success + revoked/reused failure), and
 * the optional frontend-auth middleware (anonymous when no/invalid token, user
 * resolved with a valid token, cross-tenant token does not authenticate).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { ActorType } from '@agentcms/shared';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';
import { optionalFrontendAuth } from '../../middleware/optional-frontend-auth.js';
import type { AppBindings } from '../../http/context.js';

let h: TestHarness;
let tenantId: string;

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

beforeEach(async () => {
  await truncateAll(h.client);
  const seeded = await seedDatabase(h.client.db);
  tenantId = seeded.tenantId;
});

async function login(identifier: string, password: string, site = 'default') {
  return h.app.request('/api/public/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ site, identifier, password }),
  });
}

describe('public auth: login', () => {
  it('logs in an active user by email', async () => {
    const res = await login('user@agentcms.local', 'user12345');
    expect(res.status).toBe(200);
    const data = (await res.json()).data;
    expect(data.accessToken).toBeTruthy();
    expect(data.refreshToken).toContain('.');
    expect(data.user.email).toBe('user@agentcms.local');
  });

  it('logs in by username too', async () => {
    const res = await login('testuser', 'user12345');
    expect(res.status).toBe(200);
  });

  it('rejects a wrong password (401)', async () => {
    const res = await login('user@agentcms.local', 'wrong');
    expect(res.status).toBe(401);
  });

  it('rejects a disabled user (401)', async () => {
    const res = await login('disabled@agentcms.local', 'user12345');
    expect(res.status).toBe(401);
  });

  it('rejects an unknown user (401)', async () => {
    const res = await login('ghost@agentcms.local', 'user12345');
    expect(res.status).toBe(401);
  });

  it('rejects an unknown site (400)', async () => {
    const res = await login('user@agentcms.local', 'user12345', 'no-site');
    expect(res.status).toBe(400);
  });
});

describe('public auth: refresh', () => {
  it('rotates a refresh token and revokes the old one', async () => {
    const first = (await (await login('testuser', 'user12345')).json()).data;
    const refreshed = await h.app.request('/api/public/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: first.refreshToken }),
    });
    expect(refreshed.status).toBe(200);
    const next = (await refreshed.json()).data;
    expect(next.refreshToken).not.toBe(first.refreshToken);

    // Reusing the consumed token fails.
    const reuse = await h.app.request('/api/public/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: first.refreshToken }),
    });
    expect(reuse.status).toBe(401);
  });
});

describe('optional frontend auth middleware', () => {
  /** A tiny app that echoes the resolved viewer. */
  function probeApp() {
    const app = new Hono<AppBindings>();
    app.use('*', optionalFrontendAuth(h.services.accessTokens));
    app.get('/probe', (c) => c.json({ viewer: c.get('frontendUser') ?? null }));
    return app;
  }

  it('is anonymous without a token', async () => {
    const res = await probeApp().request('/probe');
    expect((await res.json()).viewer).toBeNull();
  });

  it('is anonymous with a garbage token', async () => {
    const res = await probeApp().request('/probe', {
      headers: { authorization: 'Bearer not-a-jwt' },
    });
    expect((await res.json()).viewer).toBeNull();
  });

  it('resolves the user with a valid token', async () => {
    const data = (await (await login('testuser', 'user12345')).json()).data;
    const res = await probeApp().request('/probe', {
      headers: { authorization: `Bearer ${data.accessToken}` },
    });
    const viewer = (await res.json()).viewer;
    expect(viewer).not.toBeNull();
    expect(viewer.tenantId).toBe(tenantId);
  });

  it('does not authenticate an admin-type token as a frontend user', async () => {
    // Issue an admin-actor token; the optional frontend middleware must ignore it.
    const adminToken = await h.services.accessTokens.issue({
      actorId: '11111111-1111-1111-1111-111111111111',
      actorType: ActorType.Admin,
      tenantId,
      permissions: [],
    });
    const res = await probeApp().request('/probe', {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect((await res.json()).viewer).toBeNull();
  });
});
