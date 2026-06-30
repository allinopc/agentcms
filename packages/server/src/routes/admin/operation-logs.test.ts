/**
 * Admin operation-log (audit trail) route tests (P2.4).
 *
 * Covers the read-only list endpoint with its view_operation_logs gate: a
 * SuperAdmin can list + filter by action/result; an Author (no
 * view_operation_logs) is forbidden. Entries are tenant-scoped.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { AdminRole, ActorType } from '@agentcms/shared';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';
import { hashPassword } from '../../auth/password.js';
import { createOperationLogService } from '../../operation-logs/operation-log-service.js';
import {
  adminUsers,
  adminUserRoles,
  adminUserSites,
  roles,
} from '../../db/schema/index.js';

let h: TestHarness;
let tenantId: string;

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

async function createAdminWithRole(email: string, roleKey: string) {
  const [role] = await h.client.db
    .select({ id: roles.id })
    .from(roles)
    .where(eq(roles.key, roleKey))
    .limit(1);
  const [user] = await h.client.db
    .insert(adminUsers)
    .values({
      tenantId,
      email,
      passwordHash: await hashPassword('passw0rd123'),
      displayName: email,
    })
    .returning({ id: adminUsers.id });
  await h.client.db
    .insert(adminUserRoles)
    .values({ adminUserId: user!.id, roleId: role!.id });
  await h.client.db
    .insert(adminUserSites)
    .values({ adminUserId: user!.id, tenantId });
}

async function adminLogin(email: string): Promise<string> {
  const res = await h.app.request('/api/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'passw0rd123' }),
  });
  return (await res.json()).data.accessToken;
}

function adminHeaders(token: string) {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${token}`,
    'x-tenant-id': tenantId,
  };
}

beforeEach(async () => {
  await truncateAll(h.client);
  const seeded = await seedDatabase(h.client.db);
  tenantId = seeded.tenantId;
  await createAdminWithRole('log-admin@test.local', AdminRole.SuperAdmin);
  await createAdminWithRole('log-author@test.local', AdminRole.Author);

  const svc = createOperationLogService(h.client.db);
  await svc.record({
    tenantId,
    actorType: ActorType.Admin,
    actorId: null,
    action: 'content.publish',
    result: 'success',
  });
  await svc.record({
    tenantId,
    actorType: ActorType.Agent,
    actorId: null,
    action: 'content.create_draft',
    result: 'failure',
  });
});

describe('admin operation-log routes', () => {
  it('lists tenant audit entries (newest first) with total', async () => {
    const token = await adminLogin('log-admin@test.local');
    const res = await h.app.request('/api/admin/operation-logs', {
      headers: adminHeaders(token),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()).data;
    expect(body.total).toBe(2);
    expect(body.items).toHaveLength(2);
    expect(body.items[0].action).toBe('content.create_draft');
  });

  it('filters by action and result', async () => {
    const token = await adminLogin('log-admin@test.local');
    const byAction = await h.app.request(
      '/api/admin/operation-logs?action=content.publish',
      { headers: adminHeaders(token) },
    );
    expect((await byAction.json()).data.total).toBe(1);

    const byResult = await h.app.request(
      '/api/admin/operation-logs?result=failure',
      { headers: adminHeaders(token) },
    );
    expect((await byResult.json()).data.total).toBe(1);
  });

  it('forbids an Author (no view_operation_logs)', async () => {
    const token = await adminLogin('log-author@test.local');
    const res = await h.app.request('/api/admin/operation-logs', {
      headers: adminHeaders(token),
    });
    expect(res.status).toBe(403);
  });
});
