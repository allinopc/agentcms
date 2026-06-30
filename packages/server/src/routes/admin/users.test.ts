/**
 * Admin frontend-user management integration tests (Phase 2, M15).
 *
 * Covers list (tenant isolation + filters), detail (cross-tenant 404),
 * enable/disable with operation logging, and the manage_users permission gate.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { AdminRole, UserStatus } from '@agentcms/shared';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';
import { hashPassword } from '../../auth/password.js';
import {
  tenants,
  frontendUsers,
  adminUsers,
  adminUserRoles,
  adminUserSites,
  roles,
  operationLogs,
} from '../../db/schema/index.js';

let h: TestHarness;
let tenantId: string;
let otherTenantId: string;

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

async function login(email: string, password: string): Promise<string> {
  const res = await h.app.request('/api/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return (await res.json()).data.accessToken;
}

function headers(token: string, tenant = tenantId) {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${token}`,
    'x-tenant-id': tenant,
  };
}

async function seedFrontendUser(
  tenant: string,
  email: string,
  status = UserStatus.Active,
): Promise<string> {
  const [row] = await h.client.db
    .insert(frontendUsers)
    .values({
      tenantId: tenant,
      email,
      passwordHash: await hashPassword('supersecret'),
      status,
      nickname: email.split('@')[0],
    })
    .returning({ id: frontendUsers.id });
  return row!.id;
}

beforeEach(async () => {
  await truncateAll(h.client);
  const seeded = await seedDatabase(h.client.db);
  tenantId = seeded.tenantId;
  const [other] = await h.client.db
    .insert(tenants)
    .values({ name: 'Other Site', slug: 'other-site-users' })
    .returning({ id: tenants.id });
  otherTenantId = other!.id;
  await createAdminWithRole('admin-users@test.local', AdminRole.SuperAdmin);
  await createAdminWithRole('author@test.local', AdminRole.Author);
});

describe('admin user list', () => {
  it('lists only the active site users (tenant isolation)', async () => {
    await seedFrontendUser(tenantId, 'a@example.com');
    await seedFrontendUser(tenantId, 'b@example.com');
    await seedFrontendUser(otherTenantId, 'foreign@example.com');
    const token = await login('admin-users@test.local', 'passw0rd123');

    const res = await h.app.request('/api/admin/users?pageSize=100', {
      headers: headers(token),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    const emails: string[] = body.data.items.map(
      (u: { email: string }) => u.email,
    );
    // Active-site users are present; the other tenant's user is not.
    expect(emails).toContain('a@example.com');
    expect(emails).toContain('b@example.com');
    expect(emails).not.toContain('foreign@example.com');
    expect(body.data.items[0]).not.toHaveProperty('passwordHash');
  });

  it('filters by status and keyword', async () => {
    await seedFrontendUser(
      tenantId,
      'zeta-active@example.com',
      UserStatus.Active,
    );
    await seedFrontendUser(
      tenantId,
      'zeta-off@example.com',
      UserStatus.Disabled,
    );
    const token = await login('admin-users@test.local', 'passw0rd123');

    // Keyword scopes to a unique prefix so seeded users don't interfere.
    const byQ = await h.app.request('/api/admin/users?q=zeta-active', {
      headers: headers(token),
    });
    const qBody = await byQ.json();
    expect(qBody.data.total).toBe(1);
    expect(qBody.data.items[0].email).toBe('zeta-active@example.com');

    // Status + keyword combine.
    const byStatus = await h.app.request(
      '/api/admin/users?status=disabled&q=zeta',
      { headers: headers(token) },
    );
    const sBody = await byStatus.json();
    expect(sBody.data.total).toBe(1);
    expect(sBody.data.items[0].email).toBe('zeta-off@example.com');
  });

  it('is forbidden without manage_users (403)', async () => {
    const token = await login('author@test.local', 'passw0rd123');
    const res = await h.app.request('/api/admin/users', {
      headers: headers(token),
    });
    expect(res.status).toBe(403);
  });
});

describe('admin user detail', () => {
  it('returns a user with an empty memberships entry point', async () => {
    const id = await seedFrontendUser(tenantId, 'detail@example.com');
    const token = await login('admin-users@test.local', 'passw0rd123');
    const res = await h.app.request(`/api/admin/users/${id}`, {
      headers: headers(token),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.email).toBe('detail@example.com');
    expect(body.data.memberships).toEqual([]);
  });

  it('returns 404 for a cross-tenant user', async () => {
    const foreignId = await seedFrontendUser(otherTenantId, 'x@example.com');
    const token = await login('admin-users@test.local', 'passw0rd123');
    const res = await h.app.request(`/api/admin/users/${foreignId}`, {
      headers: headers(token),
    });
    expect(res.status).toBe(404);
  });
});

describe('admin user enable/disable', () => {
  it('disables then enables a user and logs both actions', async () => {
    const id = await seedFrontendUser(tenantId, 'toggle@example.com');
    const token = await login('admin-users@test.local', 'passw0rd123');

    const disabled = await h.app.request(`/api/admin/users/${id}/disable`, {
      method: 'POST',
      headers: headers(token),
    });
    expect(disabled.status).toBe(200);
    expect((await disabled.json()).data.status).toBe(UserStatus.Disabled);

    const enabled = await h.app.request(`/api/admin/users/${id}/enable`, {
      method: 'POST',
      headers: headers(token),
    });
    expect(enabled.status).toBe(200);
    expect((await enabled.json()).data.status).toBe(UserStatus.Active);

    const logs = await h.client.db
      .select()
      .from(operationLogs)
      .where(
        and(
          eq(operationLogs.tenantId, tenantId),
          eq(operationLogs.resourceType, 'frontend_user'),
          eq(operationLogs.resourceId, id),
        ),
      );
    expect(logs.map((l) => l.action).sort()).toEqual([
      'user.disable',
      'user.enable',
    ]);
  });

  it('cannot disable a cross-tenant user (404)', async () => {
    const foreignId = await seedFrontendUser(otherTenantId, 'safe@example.com');
    const token = await login('admin-users@test.local', 'passw0rd123');
    const res = await h.app.request(`/api/admin/users/${foreignId}/disable`, {
      method: 'POST',
      headers: headers(token),
    });
    expect(res.status).toBe(404);
  });
});
