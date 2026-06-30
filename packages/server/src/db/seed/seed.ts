/**
 * Development seed.
 *
 * Creates a baseline so the app is usable immediately and integration tests
 * have reference data:
 *  - one default site (tenant)
 *  - the 6 preset roles with their default permission sets
 *  - one platform-level super admin (tenant_id NULL) assigned super_admin
 *  - one example content model ("article")
 *  - two frontend test users (active + disabled) for access-control tests
 *
 * Idempotency is NOT a goal here; callers (CLI / tests) decide whether to
 * truncate first. The function returns the created ids for convenience.
 */

import { eq, and } from 'drizzle-orm';
import {
  PRESET_ROLE_PERMISSIONS,
  AdminRole,
  TenantStatus,
  UserStatus,
  ContentFieldType,
} from '@agentcms/shared';
import type { Database } from '../client.js';
import {
  tenants,
  adminUsers,
  adminUserRoles,
  roles,
  rolePermissions,
  contentModels,
  frontendUsers,
} from '../schema/index.js';
import { hashPassword } from '../../auth/password.js';

export interface SeedResult {
  tenantId: string;
  superAdminId: string;
  roleIds: Record<string, string>;
  articleModelId: string;
  frontendUserIds: { active: string; disabled: string };
}

export interface SeedOptions {
  /** Default super admin email. */
  superAdminEmail?: string;
  /** Default super admin password (dev only). */
  superAdminPassword?: string;
  /** Frontend test user password (dev only). */
  frontendPassword?: string;
}

/** Seeds baseline data into the given database. */
export async function seedDatabase(
  db: Database,
  options: SeedOptions = {},
): Promise<SeedResult> {
  const superAdminEmail = options.superAdminEmail ?? 'admin@agentcms.local';
  const superAdminPassword = options.superAdminPassword ?? 'admin12345';
  const frontendPassword = options.frontendPassword ?? 'user12345';

  // 1. Default site.
  const [tenant] = await db
    .insert(tenants)
    .values({
      name: 'Default Site',
      slug: 'default',
      status: TenantStatus.Active,
      defaultLocale: 'en',
      timezone: 'UTC',
    })
    .returning({ id: tenants.id });
  const tenantId = tenant!.id;

  // 2. Preset roles (global: tenant_id NULL) + their permissions.
  const roleIds: Record<string, string> = {};
  for (const key of Object.values(AdminRole)) {
    const [role] = await db
      .insert(roles)
      .values({ tenantId: null, key, name: presetRoleName(key) })
      .returning({ id: roles.id });
    roleIds[key] = role!.id;

    const actions = PRESET_ROLE_PERMISSIONS[key] ?? [];
    if (actions.length > 0) {
      await db.insert(rolePermissions).values(
        actions.map((permissionAction) => ({
          roleId: role!.id,
          permissionAction,
        })),
      );
    }
  }

  // 3. Platform-level super admin (tenant_id NULL).
  const [admin] = await db
    .insert(adminUsers)
    .values({
      tenantId: null,
      email: superAdminEmail,
      passwordHash: await hashPassword(superAdminPassword),
      displayName: 'Super Admin',
      status: UserStatus.Active,
    })
    .returning({ id: adminUsers.id });
  const superAdminId = admin!.id;

  await db.insert(adminUserRoles).values({
    adminUserId: superAdminId,
    roleId: roleIds[AdminRole.SuperAdmin]!,
  });

  // 4. Example content model.
  const [model] = await db
    .insert(contentModels)
    .values({
      tenantId,
      name: 'Article',
      slug: 'article',
      fields: [
        {
          key: 'body',
          label: 'Body',
          type: ContentFieldType.RichText,
          required: true,
        },
        { key: 'summary', label: 'Summary', type: ContentFieldType.Text },
        {
          key: 'coverImage',
          label: 'Cover Image',
          type: ContentFieldType.Media,
        },
      ],
      enabled: true,
    })
    .returning({ id: contentModels.id });
  const articleModelId = model!.id;

  // 5. Frontend test users (active + disabled).
  const frontendHash = await hashPassword(frontendPassword);
  const [activeUser] = await db
    .insert(frontendUsers)
    .values({
      tenantId,
      username: 'testuser',
      email: 'user@agentcms.local',
      passwordHash: frontendHash,
      status: UserStatus.Active,
    })
    .returning({ id: frontendUsers.id });
  const [disabledUser] = await db
    .insert(frontendUsers)
    .values({
      tenantId,
      username: 'disableduser',
      email: 'disabled@agentcms.local',
      passwordHash: frontendHash,
      status: UserStatus.Disabled,
    })
    .returning({ id: frontendUsers.id });

  return {
    tenantId,
    superAdminId,
    roleIds,
    articleModelId,
    frontendUserIds: { active: activeUser!.id, disabled: disabledUser!.id },
  };
}

function presetRoleName(key: string): string {
  const names: Record<string, string> = {
    super_admin: 'Super Admin',
    site_admin: 'Site Admin',
    editor: 'Editor',
    author: 'Author',
    customer_service: 'Customer Service',
    agent: 'Agent',
  };
  return names[key] ?? key;
}

/** Returns true if the default site already exists (for CLI idempotency check). */
export async function defaultSiteExists(db: Database): Promise<boolean> {
  const rows = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.slug, 'default'))
    .limit(1);
  return rows.length > 0;
}

/** Helper used by tests: find a role id by key (global roles). */
export async function findGlobalRoleId(
  db: Database,
  key: string,
): Promise<string | undefined> {
  const rows = await db
    .select({ id: roles.id })
    .from(roles)
    .where(and(eq(roles.key, key)))
    .limit(1);
  return rows[0]?.id;
}
