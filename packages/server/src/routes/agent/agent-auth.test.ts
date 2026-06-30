/**
 * API key management + Agent API key authentication integration tests.
 *
 * Covers: creating keys (plaintext shown once, list never leaks it), forbidden
 * scopes rejected, and the Agent key middleware across missing / invalid /
 * disabled / expired / valid keys.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { AgentAllowedAction, AgentForbiddenAction } from '@agentcms/shared';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';
import { apiKeys } from '../../db/schema/index.js';

let h: TestHarness;

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

let tenantId: string;
let adminToken: string;

beforeEach(async () => {
  await truncateAll(h.client);
  await seedDatabase(h.client.db, {
    superAdminEmail: 'admin@agentcms.local',
    superAdminPassword: 'admin12345',
  }).then((r) => {
    tenantId = r.tenantId;
  });
  const login = await h.app.request('/api/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: 'admin@agentcms.local',
      password: 'admin12345',
    }),
  });
  adminToken = (await login.json()).data.accessToken;
});

function adminHeaders() {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${adminToken}`,
    'x-tenant-id': tenantId,
  };
}

function createKey(body: unknown) {
  return h.app.request('/api/admin/api-keys', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify(body),
  });
}

describe('admin api-keys: create + list', () => {
  it('creates a key and returns plaintext exactly once', async () => {
    const res = await createKey({
      name: 'CI key',
      scope: [AgentAllowedAction.ReadContent, AgentAllowedAction.CreateDraft],
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(typeof body.data.key).toBe('string');
    expect(body.data.key.startsWith('ak_')).toBe(true);

    // List must not return plaintext or hash.
    const list = await h.app.request('/api/admin/api-keys', {
      headers: adminHeaders(),
    });
    const listed = await list.json();
    expect(listed.data.items).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain(body.data.key);
    expect(listed.data.items[0]).not.toHaveProperty('keyHash');
  });

  it('rejects a scope containing a forbidden Agent action', async () => {
    const res = await createKey({
      name: 'bad key',
      scope: [AgentAllowedAction.ReadContent, AgentForbiddenAction.ModifyUser],
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe('validation_error');
    expect(body.error.details.scope).toContain(AgentForbiddenAction.ModifyUser);
  });

  it('requires an active site (x-tenant-id)', async () => {
    const res = await h.app.request('/api/admin/api-keys', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'x',
        scope: [AgentAllowedAction.ReadContent],
      }),
    });
    expect(res.status).toBe(400);
  });
});

describe('Agent API key middleware', () => {
  async function makeKey(): Promise<string> {
    const res = await createKey({
      name: 'agent',
      scope: [AgentAllowedAction.ReadContent],
    });
    return (await res.json()).data.key;
  }

  it('rejects a missing key', async () => {
    const res = await h.app.request('/api/agent/whoami');
    expect(res.status).toBe(401);
  });

  it('rejects an invalid key', async () => {
    const res = await h.app.request('/api/agent/whoami', {
      headers: { 'x-api-key': 'ak_nonexistent.secret' },
    });
    expect(res.status).toBe(401);
  });

  it('accepts a valid key and echoes tenant + scope', async () => {
    const key = await makeKey();
    const res = await h.app.request('/api/agent/whoami', {
      headers: { 'x-api-key': key },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.tenantId).toBe(tenantId);
    expect(body.data.scope).toContain(AgentAllowedAction.ReadContent);
  });

  it('rejects a disabled key', async () => {
    const key = await makeKey();
    const id = key.slice('ak_'.length).split('.')[0];
    await h.client.db
      .update(apiKeys)
      .set({ enabled: false })
      .where(eq(apiKeys.id, id));
    const res = await h.app.request('/api/agent/whoami', {
      headers: { 'x-api-key': key },
    });
    expect(res.status).toBe(401);
  });

  it('rejects an expired key', async () => {
    const key = await makeKey();
    const id = key.slice('ak_'.length).split('.')[0];
    await h.client.db
      .update(apiKeys)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(apiKeys.id, id));
    const res = await h.app.request('/api/agent/whoami', {
      headers: { 'x-api-key': key },
    });
    expect(res.status).toBe(401);
  });

  it('disabling via the admin endpoint blocks the Agent request', async () => {
    const key = await makeKey();
    const id = key.slice('ak_'.length).split('.')[0];
    const disable = await h.app.request(`/api/admin/api-keys/${id}/disable`, {
      method: 'POST',
      headers: adminHeaders(),
    });
    expect(disable.status).toBe(200);
    const res = await h.app.request('/api/agent/whoami', {
      headers: { 'x-api-key': key },
    });
    expect(res.status).toBe(401);
  });
});
