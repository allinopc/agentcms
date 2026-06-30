/**
 * Admin-user + role management route tests (RBAC, P2.5).
 *
 * Covers admin-user CRUD, role assignment, role CRUD + permission editing, and
 * the guard rails (duplicate email, preset-role deletion, in-use-role deletion,
 * permission gating for a non-privileged admin).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { AdminRole } from '@agentcms/shared';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import { hashPassword } from '../../auth/password.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';
import {
  adminUsers,
  adminUserRoles,
  roles,
  rolePermissions,
} from '../../db/schema/index.js';

let h: TestHarness;

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

let roleIds: Record<string, string>;
let seedTenantId: string;

beforeEach(async () => {
  await truncateAll(h.client);
  const seeded = await seedDatabase(h.client.db);
  roleIds = seeded.roleIds;
  seedTenantId = seeded.tenantId;
  // super_admin gets manage_admin_users from PRESET_ROLE_PERMISSIONS at seed time.
});

function superToken() {
  return h.app
    .request('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@agentcms.local',
        password: 'admin12345',
      }),
    })
    .then((r) => r.json())
    .then((b) => b.data.accessToken as string);
}

function authHeaders(token: string) {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${token}`,
  };
}

describe('admin-user routes: CRUD', () => {
  it('lists admin users (includes the seeded super admin)', async () => {
    const token = await superToken();
    const res = await h.app.request('/api/admin/admin-users', {
      headers: authHeaders(token),
    });
    expect(res.status).toBe(200);
    const items = (await res.json()).data.items;
    expect(items.some((u: { email: string }) => u.email === 'admin@agentcms.local')).toBe(true);
    // Password hash must never be serialized.
    expect(items[0]).not.toHaveProperty('passwordHash');
  });

  it('creates an admin user with a role and exposes it (no password hash)', async () => {
    const token = await superToken();
    const res = await h.app.request('/api/admin/admin-users', {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({
        email: 'editor@new.local',
        password: 'passw0rd123',
        displayName: 'New Editor',
        roleIds: [roleIds[AdminRole.Editor]],
      }),
    });
    expect(res.status).toBe(201);
    const user = (await res.json()).data;
    expect(user.email).toBe('editor@new.local');
    expect(user).not.toHaveProperty('passwordHash');
    expect(user.roles.map((r: { key: string }) => r.key)).toContain('editor');
  });

  it('rejects a duplicate email (409)', async () => {
    const token = await superToken();
    const res = await h.app.request('/api/admin/admin-users', {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({
        email: 'admin@agentcms.local',
        password: 'passw0rd123',
      }),
    });
    expect(res.status).toBe(409);
  });

  it('rejects a short password (400)', async () => {
    const token = await superToken();
    const res = await h.app.request('/api/admin/admin-users', {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({ email: 'x@y.local', password: 'short' }),
    });
    expect(res.status).toBe(400);
  });

  it('updates status and replaces roles', async () => {
    const token = await superToken();
    const created = (
      await (
        await h.app.request('/api/admin/admin-users', {
          method: 'POST',
          headers: authHeaders(token),
          body: JSON.stringify({
            email: 'svc@new.local',
            password: 'passw0rd123',
            roleIds: [roleIds[AdminRole.Author]],
          }),
        })
      ).json()
    ).data;

    const patched = await h.app.request(
      `/api/admin/admin-users/${created.id}`,
      {
        method: 'PATCH',
        headers: authHeaders(token),
        body: JSON.stringify({ status: 'disabled' }),
      },
    );
    expect((await patched.json()).data.status).toBe('disabled');

    const roled = await h.app.request(
      `/api/admin/admin-users/${created.id}/roles`,
      {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify({ roleIds: [roleIds[AdminRole.Editor]] }),
      },
    );
    const keys = (await roled.json()).data.roles.map(
      (r: { key: string }) => r.key,
    );
    expect(keys).toEqual(['editor']);
  });
});

describe('role routes: CRUD + permissions', () => {
  it('lists roles with permission sets', async () => {
    const token = await superToken();
    const res = await h.app.request('/api/admin/roles', {
      headers: authHeaders(token),
    });
    expect(res.status).toBe(200);
    const items = (await res.json()).data.items;
    const superRole = items.find((r: { key: string }) => r.key === 'super_admin');
    expect(superRole.isPreset).toBe(true);
    expect(superRole.permissions).toContain('manage_sites');
  });

  it('creates a custom role and edits its permissions', async () => {
    const token = await superToken();
    const created = await h.app.request('/api/admin/roles', {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({
        key: 'reviewer',
        name: 'Reviewer',
        permissions: ['publish_content'],
      }),
    });
    expect(created.status).toBe(201);
    const role = (await created.json()).data;
    expect(role.isPreset).toBe(false);

    const perm = await h.app.request(
      `/api/admin/roles/${role.id}/permissions`,
      {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify({
          permissions: ['publish_content', 'edit_content'],
        }),
      },
    );
    const updated = (await perm.json()).data;
    expect(updated.permissions.sort()).toEqual(
      ['edit_content', 'publish_content'].sort(),
    );
  });

  it('rejects an unknown permission action (400)', async () => {
    const token = await superToken();
    const res = await h.app.request('/api/admin/roles', {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({
        key: 'bad',
        name: 'Bad',
        permissions: ['not_a_real_permission'],
      }),
    });
    expect(res.status).toBe(400);
  });

  it('refuses to delete a preset role (409)', async () => {
    const token = await superToken();
    const res = await h.app.request(
      `/api/admin/roles/${roleIds[AdminRole.Editor]}`,
      { method: 'DELETE', headers: authHeaders(token) },
    );
    expect(res.status).toBe(409);
  });

  it('refuses to delete a role still assigned to a user (409)', async () => {
    const token = await superToken();
    const role = (
      await (
        await h.app.request('/api/admin/roles', {
          method: 'POST',
          headers: authHeaders(token),
          body: JSON.stringify({ key: 'temp', name: 'Temp' }),
        })
      ).json()
    ).data;
    await h.app.request('/api/admin/admin-users', {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({
        email: 'holder@new.local',
        password: 'passw0rd123',
        roleIds: [role.id],
      }),
    });
    const res = await h.app.request(`/api/admin/roles/${role.id}`, {
      method: 'DELETE',
      headers: authHeaders(token),
    });
    expect(res.status).toBe(409);
  });

  it('deletes an unused custom role (200)', async () => {
    const token = await superToken();
    const role = (
      await (
        await h.app.request('/api/admin/roles', {
          method: 'POST',
          headers: authHeaders(token),
          body: JSON.stringify({ key: 'disposable', name: 'Disposable' }),
        })
      ).json()
    ).data;
    const res = await h.app.request(`/api/admin/roles/${role.id}`, {
      method: 'DELETE',
      headers: authHeaders(token),
    });
    expect(res.status).toBe(200);
  });
});

describe('admin-user routes: permission gating', () => {
  it('an admin without manage_admin_users is forbidden (403)', async () => {
    // Create an editor admin (editor role lacks manage_admin_users).
    const [user] = await h.client.db
      .insert(adminUsers)
      .values({
        tenantId: null,
        email: 'plain-editor@test.local',
        passwordHash: await hashPassword('passw0rd123'),
        displayName: 'Plain',
        status: 'active',
      })
      .returning({ id: adminUsers.id });
    const [editorRole] = await h.client.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, AdminRole.Editor));
    await h.client.db
      .insert(adminUserRoles)
      .values({ adminUserId: user!.id, roleId: editorRole!.id });

    const token = await h.app
      .request('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'plain-editor@test.local',
          password: 'passw0rd123',
        }),
      })
      .then((r) => r.json())
      .then((b) => b.data.accessToken as string);

    const res = await h.app.request('/api/admin/admin-users', {
      headers: authHeaders(token),
    });
    expect(res.status).toBe(403);
  });

  it('a site-scoped admin holding manage_admin_users is still forbidden (platform-admin gate)', async () => {
    // Custom role granting manage_admin_users, assigned to a tenant-scoped
    // admin. requirePlatformAdmin must still block them (defense in depth).
    const [role] = await h.client.db
      .insert(roles)
      .values({ tenantId: null, key: 'site_rbac', name: 'Site RBAC' })
      .returning({ id: roles.id });
    await h.client.db.insert(rolePermissions).values({
      roleId: role!.id,
      permissionAction: 'manage_admin_users',
    });
    const [user] = await h.client.db
      .insert(adminUsers)
      .values({
        // tenant_id NON-null → site-scoped admin, not platform.
        tenantId: seedTenantId,
        email: 'site-rbac@test.local',
        passwordHash: await hashPassword('passw0rd123'),
        status: 'active',
      })
      .returning({ id: adminUsers.id });
    await h.client.db
      .insert(adminUserRoles)
      .values({ adminUserId: user!.id, roleId: role!.id });

    const token = await h.app
      .request('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'site-rbac@test.local',
          password: 'passw0rd123',
        }),
      })
      .then((r) => r.json())
      .then((b) => b.data.accessToken as string);

    const res = await h.app.request('/api/admin/admin-users', {
      headers: authHeaders(token),
    });
    expect(res.status).toBe(403);
  });
});

describe('admin-user routes: super-admin lockout guards', () => {
  it('refuses to disable the last super admin (409)', async () => {
    const token = await superToken();
    const seeded = (
      await (
        await h.app.request('/api/admin/admin-users', {
          headers: authHeaders(token),
        })
      ).json()
    ).data.items as Array<{ id: string; email: string }>;
    const superUser = seeded.find((u) => u.email === 'admin@agentcms.local')!;
    const res = await h.app.request(
      `/api/admin/admin-users/${superUser.id}`,
      {
        method: 'PATCH',
        headers: authHeaders(token),
        body: JSON.stringify({ status: 'disabled' }),
      },
    );
    expect(res.status).toBe(409);
  });

  it('refuses to strip the super_admin role from the last super admin (409)', async () => {
    const token = await superToken();
    const seeded = (
      await (
        await h.app.request('/api/admin/admin-users', {
          headers: authHeaders(token),
        })
      ).json()
    ).data.items as Array<{ id: string; email: string }>;
    const superUser = seeded.find((u) => u.email === 'admin@agentcms.local')!;
    const res = await h.app.request(
      `/api/admin/admin-users/${superUser.id}/roles`,
      {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify({ roleIds: [roleIds[AdminRole.Editor]] }),
      },
    );
    expect(res.status).toBe(409);
  });

  it('refuses to modify the preset super_admin role permissions (409)', async () => {
    const token = await superToken();
    const res = await h.app.request(
      `/api/admin/roles/${roleIds[AdminRole.SuperAdmin]}/permissions`,
      {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify({ permissions: ['manage_sites'] }),
      },
    );
    expect(res.status).toBe(409);
  });
});
