/**
 * API key routes operation-log integration test (Task 8.3 Step 3).
 *
 * Confirms creating and disabling an API key each record an operation log entry
 * for the active site (actions api_key.create + api_key.disable).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';
import { operationLogs } from '../../db/schema/index.js';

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

async function superAdminToken(): Promise<string> {
  const res = await h.app.request('/api/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: 'admin@agentcms.local',
      password: 'admin12345',
    }),
  });
  return (await res.json()).data.accessToken;
}

function headers(token: string) {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${token}`,
    'x-tenant-id': tenantId,
  };
}

describe('api key routes: operation logging', () => {
  it('logs api_key.create and api_key.disable', async () => {
    const token = await superAdminToken();

    const created = await h.app.request('/api/admin/api-keys', {
      method: 'POST',
      headers: headers(token),
      body: JSON.stringify({ name: 'CI key', scope: ['read_content'] }),
    });
    expect(created.status).toBe(201);
    const keyId = (await created.json()).data.id;

    const disabled = await h.app.request(
      `/api/admin/api-keys/${keyId}/disable`,
      { method: 'POST', headers: headers(token) },
    );
    expect(disabled.status).toBe(200);

    const logs = await h.client.db
      .select()
      .from(operationLogs)
      .where(
        and(
          eq(operationLogs.tenantId, tenantId),
          eq(operationLogs.resourceType, 'api_key'),
          eq(operationLogs.resourceId, keyId),
        ),
      );
    const actions = logs.map((l) => l.action).sort();
    expect(actions).toEqual(['api_key.create', 'api_key.disable']);
  });
});
