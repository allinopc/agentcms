/**
 * Permission + tenant-resolution integration tests.
 *
 * Exercises the admin middleware stack via the api-keys routes (which require
 * `manage_api_keys` + an authorized active site):
 *  - permission denial for an admin lacking the action
 *  - tenant resolution: missing site, unauthorized site, authorized site
 *
 * Builds a second site and a site-scoped admin to validate scoping.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  AdminRole,
  AdminPermission,
  AgentAllowedAction,
} from '@agentcms/shared';
import { truncateAll } from '../db/test-utils/index.js';
import { seedDatabase } from '../db/seed/seed.js';
import { hashPassword } from '../auth/password.js';
import {
  createTestHarness,
  type TestHarness,
} from '../test-support/harness.js';
import {
  tenants,
  adminUsers,
  adminUserRoles,
  adminUserSites,
  roles,
  rolePermissions,
} from '../db/schema/index.js';

let h: TestHarness;

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

let homeTenant: string;
let otherTenant: string;

async function loginToken(email: string, password: string): Promise<string> {
  const res = await h.app.request('/api/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return (await res.json()).data.accessToken;
}

beforeEach(async () => {
  await truncateAll(h.client);
  const seeded = await seedDatabase(h.client.db);
  homeTenant = seeded.tenantId;
  const [other] = await h.client.db
    .insert(tenants)
    .values({ name: 'Other Site', slug: 'other' })
    .returning({ id: tenants.id });
  otherTenant = other!.id;
});

describe('permission enforcement', () => {
  it('denies an admin lacking manage_api_keys (403)', async () => {
    // Create a site-scoped admin with the "author" role (no manage_api_keys).
    const [author] = await h.client.db
      .insert(adminUsers)
      .values({
        tenantId: homeTenant,
        email: 'author@site.local',
        passwordHash: await hashPassword('author12345'),
        displayName: 'Author',
        status: 'active',
      })
      .returning({ id: adminUsers.id });
    // Find the seeded global author role.
    const [authorRole] = await h.client.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, AdminRole.Author));
    await h.client.db.insert(adminUserRoles).values({
      adminUserId: author!.id,
      roleId: authorRole!.id,
    });
    await h.client.db.insert(adminUserSites).values({
      adminUserId: author!.id,
      tenantId: homeTenant,
    });

    const token = await loginToken('author@site.local', 'author12345');
    const res = await h.app.request('/api/admin/api-keys', {
      headers: { authorization: `Bearer ${token}`, 'x-tenant-id': homeTenant },
    });
    expect(res.status).toBe(403);
  });

  it('allows a custom role once manage_api_keys is granted', async () => {
    // Create a custom role with manage_api_keys and assign it.
    const [customRole] = await h.client.db
      .insert(roles)
      .values({ tenantId: homeTenant, key: 'key_manager', name: 'Key Manager' })
      .returning({ id: roles.id });
    await h.client.db.insert(rolePermissions).values({
      roleId: customRole!.id,
      permissionAction: AdminPermission.ManageApiKeys,
    });
    const [user] = await h.client.db
      .insert(adminUsers)
      .values({
        tenantId: homeTenant,
        email: 'km@site.local',
        passwordHash: await hashPassword('km12345678'),
        displayName: 'KM',
        status: 'active',
      })
      .returning({ id: adminUsers.id });
    await h.client.db
      .insert(adminUserRoles)
      .values({ adminUserId: user!.id, roleId: customRole!.id });
    await h.client.db
      .insert(adminUserSites)
      .values({ adminUserId: user!.id, tenantId: homeTenant });

    const token = await loginToken('km@site.local', 'km12345678');
    const res = await h.app.request('/api/admin/api-keys', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        'x-tenant-id': homeTenant,
      },
      body: JSON.stringify({
        name: 'k',
        scope: [AgentAllowedAction.ReadContent],
      }),
    });
    expect(res.status).toBe(201);
  });
});

describe('tenant resolution', () => {
  async function siteScopedAdminToken(): Promise<string> {
    const [user] = await h.client.db
      .insert(adminUsers)
      .values({
        tenantId: homeTenant,
        email: 'siteadmin@site.local',
        passwordHash: await hashPassword('site12345678'),
        displayName: 'Site Admin',
        status: 'active',
      })
      .returning({ id: adminUsers.id });
    const [siteAdminRole] = await h.client.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, AdminRole.SiteAdmin));
    await h.client.db
      .insert(adminUserRoles)
      .values({ adminUserId: user!.id, roleId: siteAdminRole!.id });
    await h.client.db
      .insert(adminUserSites)
      .values({ adminUserId: user!.id, tenantId: homeTenant });
    return loginToken('siteadmin@site.local', 'site12345678');
  }

  it('fails without a site context (400)', async () => {
    const token = await siteScopedAdminToken();
    const res = await h.app.request('/api/admin/api-keys', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(400);
  });

  it('fails for a site the admin cannot access (403)', async () => {
    const token = await siteScopedAdminToken();
    const res = await h.app.request('/api/admin/api-keys', {
      headers: { authorization: `Bearer ${token}`, 'x-tenant-id': otherTenant },
    });
    expect(res.status).toBe(403);
  });

  it('succeeds for an authorized site', async () => {
    const token = await siteScopedAdminToken();
    const res = await h.app.request('/api/admin/api-keys', {
      headers: { authorization: `Bearer ${token}`, 'x-tenant-id': homeTenant },
    });
    expect(res.status).toBe(200);
  });

  it('lets a platform super admin switch to any site', async () => {
    // The seeded super admin is platform-level (tenant_id NULL).
    const token = await loginToken('admin@agentcms.local', 'admin12345');
    const res = await h.app.request('/api/admin/api-keys', {
      headers: { authorization: `Bearer ${token}`, 'x-tenant-id': otherTenant },
    });
    expect(res.status).toBe(200);
  });

  it('fails for an unknown site (404)', async () => {
    const token = await loginToken('admin@agentcms.local', 'admin12345');
    const res = await h.app.request('/api/admin/api-keys', {
      headers: {
        authorization: `Bearer ${token}`,
        'x-tenant-id': '00000000-0000-0000-0000-000000000000',
      },
    });
    expect(res.status).toBe(404);
  });
});
