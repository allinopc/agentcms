/**
 * Seed integration test.
 *
 * Runs against the isolated test database. Verifies the seed creates the
 * default site, preset roles with permissions, a super admin (platform-level),
 * an example content model, and frontend test users.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { AdminRole } from '@agentcms/shared';
import { createTestDbClient, truncateAll } from './test-utils/index.js';
import { seedDatabase, defaultSiteExists } from './seed/seed.js';
import type { DbClient } from './client.js';
import {
  tenants,
  adminUsers,
  roles,
  rolePermissions,
  adminUserRoles,
  contentModels,
  frontendUsers,
} from './schema/index.js';

let client: DbClient;

beforeAll(() => {
  client = createTestDbClient();
});

afterAll(async () => {
  await client.close();
});

beforeEach(async () => {
  await truncateAll(client);
});

describe('seedDatabase', () => {
  it('creates the default site, roles, super admin, model, and users', async () => {
    const result = await seedDatabase(client.db);

    // Default site.
    const site = await client.db
      .select()
      .from(tenants)
      .where(eq(tenants.slug, 'default'));
    expect(site).toHaveLength(1);
    expect(site[0]!.id).toBe(result.tenantId);

    // 6 preset roles, all global (tenant_id NULL).
    const allRoles = await client.db.select().from(roles);
    expect(allRoles).toHaveLength(Object.keys(AdminRole).length);
    expect(allRoles.every((r) => r.tenantId === null)).toBe(true);

    // super_admin role has permissions assigned.
    const superRoleId = result.roleIds[AdminRole.SuperAdmin]!;
    const superPerms = await client.db
      .select()
      .from(rolePermissions)
      .where(eq(rolePermissions.roleId, superRoleId));
    expect(superPerms.length).toBeGreaterThan(0);

    // Super admin: platform-level (tenant_id NULL) + assigned super_admin role.
    const admin = await client.db
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.id, result.superAdminId));
    expect(admin[0]!.tenantId).toBeNull();
    const assignment = await client.db
      .select()
      .from(adminUserRoles)
      .where(eq(adminUserRoles.adminUserId, result.superAdminId));
    expect(assignment[0]!.roleId).toBe(superRoleId);

    // Example content model bound to the tenant.
    const model = await client.db
      .select()
      .from(contentModels)
      .where(eq(contentModels.id, result.articleModelId));
    expect(model[0]!.slug).toBe('article');
    expect(model[0]!.tenantId).toBe(result.tenantId);

    // Two frontend users (active + disabled).
    const users = await client.db
      .select()
      .from(frontendUsers)
      .where(eq(frontendUsers.tenantId, result.tenantId));
    expect(users).toHaveLength(2);
    const statuses = users.map((u) => u.status).sort();
    expect(statuses).toEqual(['active', 'disabled']);

    // No plaintext password stored.
    expect(admin[0]!.passwordHash).not.toContain('admin12345');
    expect(admin[0]!.passwordHash.startsWith('scrypt$')).toBe(true);
  });

  it('reports default site existence for idempotency checks', async () => {
    expect(await defaultSiteExists(client.db)).toBe(false);
    await seedDatabase(client.db);
    expect(await defaultSiteExists(client.db)).toBe(true);
  });
});
