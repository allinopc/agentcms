/**
 * Admin identity + permission resolution.
 *
 * Loads an admin user by email/id and resolves their effective permission set
 * by joining role assignments to `role_permissions`. Permissions are computed
 * dynamically from the database (never hardcoded), so editing a role's
 * permissions takes effect on the next token issuance.
 */

import { and, eq, inArray } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import {
  adminUsers,
  adminUserRoles,
  rolePermissions,
  adminUserSites,
} from '../db/schema/index.js';
import type { AdminUser } from '../db/schema/index.js';

/** Resolves the distinct permission action keys granted to an admin user. */
export async function resolveAdminPermissions(
  db: Database,
  adminUserId: string,
): Promise<string[]> {
  const rows = await db
    .select({ action: rolePermissions.permissionAction })
    .from(adminUserRoles)
    .innerJoin(
      rolePermissions,
      eq(rolePermissions.roleId, adminUserRoles.roleId),
    )
    .where(eq(adminUserRoles.adminUserId, adminUserId));

  return [...new Set(rows.map((r) => r.action))];
}

/** Finds an admin user by email (case-sensitive match on stored value). */
export async function findAdminByEmail(
  db: Database,
  email: string,
): Promise<AdminUser | undefined> {
  const [row] = await db
    .select()
    .from(adminUsers)
    .where(eq(adminUsers.email, email))
    .limit(1);
  return row;
}

/** Finds an admin user by id. */
export async function findAdminById(
  db: Database,
  id: string,
): Promise<AdminUser | undefined> {
  const [row] = await db
    .select()
    .from(adminUsers)
    .where(eq(adminUsers.id, id))
    .limit(1);
  return row;
}

/**
 * Returns true if the admin user may access the given tenant.
 *
 * Platform-level admins (tenant_id NULL) may access any site. Site-scoped
 * admins may access only sites explicitly granted via `admin_user_sites` (or
 * their home tenant).
 */
export async function canAccessSite(
  db: Database,
  user: Pick<AdminUser, 'id' | 'tenantId'>,
  tenantId: string,
): Promise<boolean> {
  if (user.tenantId === null) return true;
  if (user.tenantId === tenantId) return true;
  const granted = await db
    .select({ tenantId: adminUserSites.tenantId })
    .from(adminUserSites)
    .where(
      and(
        eq(adminUserSites.adminUserId, user.id),
        inArray(adminUserSites.tenantId, [tenantId]),
      ),
    )
    .limit(1);
  return granted.length > 0;
}
