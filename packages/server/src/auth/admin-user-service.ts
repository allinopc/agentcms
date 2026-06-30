/**
 * Admin-user + role management service (RBAC, P2.5).
 *
 * CRUD for backend admin users (separate from frontend site users) and for the
 * configurable roles they hold. Roles map to permission actions via
 * `role_permissions`; admins assign roles to users and sites to users.
 *
 * Guards worth noting:
 *  - email is globally unique → ConflictError on duplicate.
 *  - a preset role (global, tenant_id NULL, key in AdminRole) cannot be deleted.
 *  - permission actions are validated against the known action set.
 */

import { eq, inArray, asc, and, isNull } from 'drizzle-orm';
import {
  AdminRole,
  isAdminPermission,
  type AdminPermission,
} from '@agentcms/shared';
import type { Database } from '../db/client.js';
import {
  adminUsers,
  adminUserRoles,
  adminUserSites,
  roles,
  rolePermissions,
  type AdminUser,
  type Role,
} from '../db/schema/index.js';
import {
  ConflictError,
  ValidationError,
  NotFoundError,
} from '../errors/app-error.js';
import { hashPassword } from './password.js';
import type { SessionRevocation } from './session-revocation.js';

const PRESET_ROLE_KEYS = new Set<string>(Object.values(AdminRole));

/** Public wire shape for an admin user (never exposes the password hash). */
export interface SerializedAdminUser {
  id: string;
  tenantId: string | null;
  email: string;
  displayName: string | null;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
  roles: Array<{ id: string; key: string; name: string }>;
  siteIds: string[];
}

/** Public wire shape for a role, with its granted permission actions. */
export interface SerializedRole {
  id: string;
  tenantId: string | null;
  key: string;
  name: string;
  isPreset: boolean;
  permissions: string[];
}

export interface CreateAdminUserInput {
  email: string;
  password: string;
  displayName?: string;
  tenantId?: string | null;
  status?: string;
  roleIds?: string[];
  siteIds?: string[];
}

export interface UpdateAdminUserInput {
  displayName?: string;
  status?: string;
  tenantId?: string | null;
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const VALID_STATUSES = new Set(['active', 'disabled', 'pending_verification']);

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  );
}

export interface AdminUserService {
  listAdminUsers(): Promise<SerializedAdminUser[]>;
  getAdminUser(id: string): Promise<SerializedAdminUser | undefined>;
  createAdminUser(input: CreateAdminUserInput): Promise<SerializedAdminUser>;
  updateAdminUser(
    id: string,
    input: UpdateAdminUserInput,
  ): Promise<SerializedAdminUser>;
  setAdminUserRoles(id: string, roleIds: string[]): Promise<SerializedAdminUser>;
  setAdminUserSites(id: string, siteIds: string[]): Promise<SerializedAdminUser>;
  listRoles(): Promise<SerializedRole[]>;
  createRole(input: {
    key: string;
    name: string;
    tenantId?: string | null;
    permissions?: string[];
  }): Promise<SerializedRole>;
  updateRole(id: string, input: { name?: string }): Promise<SerializedRole>;
  setRolePermissions(id: string, permissions: string[]): Promise<SerializedRole>;
  deleteRole(id: string): Promise<void>;
}

export function createAdminUserService(
  db: Database,
  sessionRevocation?: SessionRevocation,
): AdminUserService {
  /** Loads roles + sites for a set of users and assembles the wire shape. */
  async function serializeUsers(
    users: AdminUser[],
  ): Promise<SerializedAdminUser[]> {
    if (users.length === 0) return [];
    const ids = users.map((u) => u.id);
    const roleRows = await db
      .select({
        adminUserId: adminUserRoles.adminUserId,
        id: roles.id,
        key: roles.key,
        name: roles.name,
      })
      .from(adminUserRoles)
      .innerJoin(roles, eq(roles.id, adminUserRoles.roleId))
      .where(inArray(adminUserRoles.adminUserId, ids));
    const siteRows = await db
      .select({
        adminUserId: adminUserSites.adminUserId,
        tenantId: adminUserSites.tenantId,
      })
      .from(adminUserSites)
      .where(inArray(adminUserSites.adminUserId, ids));

    return users.map((u) => ({
      id: u.id,
      tenantId: u.tenantId,
      email: u.email,
      displayName: u.displayName,
      status: u.status,
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
      createdAt: u.createdAt.toISOString(),
      roles: roleRows
        .filter((r) => r.adminUserId === u.id)
        .map((r) => ({ id: r.id, key: r.key, name: r.name })),
      siteIds: siteRows
        .filter((s) => s.adminUserId === u.id)
        .map((s) => s.tenantId),
    }));
  }

  async function loadUser(id: string): Promise<AdminUser> {
    const [row] = await db
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.id, id))
      .limit(1);
    if (!row) throw new NotFoundError('Admin user not found');
    return row;
  }

  async function serializeOne(id: string): Promise<SerializedAdminUser> {
    const user = await loadUser(id);
    const [serialized] = await serializeUsers([user]);
    return serialized!;
  }

  /** Validates a set of role ids exists; throws if any is unknown. */
  async function assertRolesExist(roleIds: string[]): Promise<void> {
    if (roleIds.length === 0) return;
    const found = await db
      .select({ id: roles.id })
      .from(roles)
      .where(inArray(roles.id, roleIds));
    if (found.length !== new Set(roleIds).size) {
      throw new ValidationError('Unknown role id', { roleIds: ['invalid'] });
    }
  }

  async function rolePermsFor(roleIds: string[]) {
    if (roleIds.length === 0)
      return new Map<string, string[]>();
    const rows = await db
      .select({
        roleId: rolePermissions.roleId,
        action: rolePermissions.permissionAction,
      })
      .from(rolePermissions)
      .where(inArray(rolePermissions.roleId, roleIds));
    const map = new Map<string, string[]>();
    for (const r of rows) {
      const list = map.get(r.roleId) ?? [];
      list.push(r.action);
      map.set(r.roleId, list);
    }
    return map;
  }

  function serializeRole(role: Role, permissions: string[]): SerializedRole {
    return {
      id: role.id,
      tenantId: role.tenantId,
      key: role.key,
      name: role.name,
      isPreset: role.tenantId === null && PRESET_ROLE_KEYS.has(role.key),
      permissions,
    };
  }

  function validatePermissions(actions: string[]): AdminPermission[] {
    const invalid = actions.filter((a) => !isAdminPermission(a));
    if (invalid.length > 0) {
      throw new ValidationError('Unknown permission action', {
        permissions: invalid,
      });
    }
    return [...new Set(actions)] as AdminPermission[];
  }

  /** Revokes a user's already-issued access tokens (no-op without a store). */
  async function revokeSessions(id: string): Promise<void> {
    if (sessionRevocation) await sessionRevocation.revokeUser(id);
  }

  /** Distinct admin-user ids currently assigned a given role. */
  async function usersWithRole(roleId: string): Promise<string[]> {
    const rows = await db
      .select({ adminUserId: adminUserRoles.adminUserId })
      .from(adminUserRoles)
      .where(eq(adminUserRoles.roleId, roleId));
    return [...new Set(rows.map((r) => r.adminUserId))];
  }

  /** Id of the preset (global) super_admin role, if it exists. */
  async function superAdminRoleId(): Promise<string | undefined> {
    const [row] = await db
      .select({ id: roles.id })
      .from(roles)
      .where(and(eq(roles.key, AdminRole.SuperAdmin), isNull(roles.tenantId)))
      .limit(1);
    return row?.id;
  }

  /** True if the user currently holds the preset super_admin role. */
  async function userIsSuperAdmin(id: string): Promise<boolean> {
    const roleId = await superAdminRoleId();
    if (!roleId) return false;
    const [row] = await db
      .select({ adminUserId: adminUserRoles.adminUserId })
      .from(adminUserRoles)
      .where(
        and(
          eq(adminUserRoles.adminUserId, id),
          eq(adminUserRoles.roleId, roleId),
        ),
      )
      .limit(1);
    return !!row;
  }

  /** Count of active admins holding the preset super_admin role. */
  async function activeSuperAdminCount(): Promise<number> {
    const roleId = await superAdminRoleId();
    if (!roleId) return 0;
    const rows = await db
      .select({ id: adminUsers.id })
      .from(adminUserRoles)
      .innerJoin(adminUsers, eq(adminUsers.id, adminUserRoles.adminUserId))
      .where(
        and(
          eq(adminUserRoles.roleId, roleId),
          eq(adminUsers.status, 'active'),
        ),
      );
    return new Set(rows.map((r) => r.id)).size;
  }

  /**
   * Guards against removing the platform's last active super admin — which
   * would lock everyone out of RBAC. `losing` describes the change about to be
   * applied to `id` (deactivation or dropping the super_admin role).
   */
  async function assertNotLastSuperAdmin(
    id: string,
    losing: 'active' | 'role',
  ): Promise<void> {
    if (!(await userIsSuperAdmin(id))) return;
    // Only this user is at risk of leaving the active-super-admin set.
    if ((await activeSuperAdminCount()) <= 1) {
      throw new ConflictError(
        losing === 'active'
          ? 'Cannot disable the last active super administrator'
          : 'Cannot remove the super_admin role from the last super administrator',
      );
    }
  }

  return {
    async listAdminUsers() {
      const users = await db
        .select()
        .from(adminUsers)
        .orderBy(asc(adminUsers.email));
      return serializeUsers(users);
    },

    async getAdminUser(id) {
      const [row] = await db
        .select()
        .from(adminUsers)
        .where(eq(adminUsers.id, id))
        .limit(1);
      if (!row) return undefined;
      const [serialized] = await serializeUsers([row]);
      return serialized;
    },

    async createAdminUser(input) {
      const email = input.email?.trim() ?? '';
      const details: Record<string, string[]> = {};
      if (!EMAIL_RE.test(email)) details.email = ['invalid'];
      if (!input.password || input.password.length < 8) {
        details.password = ['min_length_8'];
      }
      if (input.status && !VALID_STATUSES.has(input.status)) {
        details.status = ['invalid'];
      }
      if (Object.keys(details).length > 0) {
        throw new ValidationError('Invalid admin user payload', details);
      }
      await assertRolesExist(input.roleIds ?? []);

      // Pre-check keeps the common duplicate case a clean 409 rather than
      // relying solely on the unique-violation catch (whose error shape can
      // vary by driver/wrapper).
      const existing = await db
        .select({ id: adminUsers.id })
        .from(adminUsers)
        .where(eq(adminUsers.email, email))
        .limit(1);
      if (existing.length > 0) {
        throw new ConflictError(`Email "${email}" is already in use`);
      }

      const passwordHash = await hashPassword(input.password);
      const roleIds = input.roleIds ? [...new Set(input.roleIds)] : [];
      const siteIds = input.siteIds ? [...new Set(input.siteIds)] : [];

      let user: AdminUser;
      try {
        user = await db.transaction(async (tx) => {
          const [row] = await tx
            .insert(adminUsers)
            .values({
              email,
              passwordHash,
              displayName: input.displayName?.trim() || null,
              tenantId: input.tenantId ?? null,
              status: input.status || 'active',
            })
            .returning();
          const created = row!;
          if (roleIds.length > 0) {
            await tx.insert(adminUserRoles).values(
              roleIds.map((roleId) => ({ adminUserId: created.id, roleId })),
            );
          }
          if (siteIds.length > 0) {
            await tx.insert(adminUserSites).values(
              siteIds.map((tenantId) => ({
                adminUserId: created.id,
                tenantId,
              })),
            );
          }
          return created;
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ConflictError(`Email "${email}" is already in use`);
        }
        throw err;
      }

      return serializeOne(user.id);
    },

    async updateAdminUser(id, input) {
      await loadUser(id);
      const patch: Partial<typeof adminUsers.$inferInsert> = {};
      if (input.displayName !== undefined) {
        patch.displayName = input.displayName.trim() || null;
      }
      if (input.status !== undefined) {
        if (!VALID_STATUSES.has(input.status)) {
          throw new ValidationError('Invalid admin user payload', {
            status: ['invalid'],
          });
        }
        // Deactivating the last active super admin would lock RBAC.
        if (input.status !== 'active') {
          await assertNotLastSuperAdmin(id, 'active');
        }
        patch.status = input.status;
      }
      if (input.tenantId !== undefined) {
        patch.tenantId = input.tenantId;
      }
      if (Object.keys(patch).length > 0) {
        await db.update(adminUsers).set(patch).where(eq(adminUsers.id, id));
        // Status (ban) or tenant (scope) changes must invalidate live tokens.
        if (patch.status !== undefined || patch.tenantId !== undefined) {
          await revokeSessions(id);
        }
      }
      return serializeOne(id);
    },

    async setAdminUserRoles(id, roleIds) {
      await loadUser(id);
      await assertRolesExist(roleIds);
      const nextIds = new Set(roleIds);
      const superRoleId = await superAdminRoleId();
      // Dropping super_admin from the last super admin would lock RBAC.
      if (superRoleId && !nextIds.has(superRoleId)) {
        await assertNotLastSuperAdmin(id, 'role');
      }
      await db.transaction(async (tx) => {
        await tx
          .delete(adminUserRoles)
          .where(eq(adminUserRoles.adminUserId, id));
        if (nextIds.size > 0) {
          await tx.insert(adminUserRoles).values(
            [...nextIds].map((roleId) => ({ adminUserId: id, roleId })),
          );
        }
      });
      // Role change alters the user's effective permissions — invalidate tokens
      // so the old (possibly elevated) permission set stops working immediately.
      await revokeSessions(id);
      return serializeOne(id);
    },

    async setAdminUserSites(id, siteIds) {
      await loadUser(id);
      await db
        .delete(adminUserSites)
        .where(eq(adminUserSites.adminUserId, id));
      if (siteIds.length > 0) {
        await db.insert(adminUserSites).values(
          [...new Set(siteIds)].map((tenantId) => ({
            adminUserId: id,
            tenantId,
          })),
        );
      }
      return serializeOne(id);
    },

    async listRoles() {
      const allRoles = await db.select().from(roles).orderBy(asc(roles.key));
      const perms = await rolePermsFor(allRoles.map((r) => r.id));
      return allRoles.map((r) => serializeRole(r, perms.get(r.id) ?? []));
    },

    async createRole(input) {
      const key = input.key?.trim() ?? '';
      const name = input.name?.trim() ?? '';
      const details: Record<string, string[]> = {};
      if (!/^[a-z][a-z0-9_]*$/.test(key)) details.key = ['invalid_format'];
      if (!name) details.name = ['required'];
      if (Object.keys(details).length > 0) {
        throw new ValidationError('Invalid role payload', details);
      }
      const permissions = validatePermissions(input.permissions ?? []);

      let role: Role;
      try {
        role = await db.transaction(async (tx) => {
          const [row] = await tx
            .insert(roles)
            .values({ key, name, tenantId: input.tenantId ?? null })
            .returning();
          const created = row!;
          if (permissions.length > 0) {
            await tx.insert(rolePermissions).values(
              permissions.map((permissionAction) => ({
                roleId: created.id,
                permissionAction,
              })),
            );
          }
          return created;
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ConflictError(`Role key "${key}" already exists`);
        }
        throw err;
      }
      return serializeRole(role, permissions);
    },

    async updateRole(id, input) {
      const [role] = await db
        .select()
        .from(roles)
        .where(eq(roles.id, id))
        .limit(1);
      if (!role) throw new NotFoundError('Role not found');
      if (input.name !== undefined) {
        const name = input.name.trim();
        if (!name) {
          throw new ValidationError('Invalid role payload', {
            name: ['required'],
          });
        }
        await db.update(roles).set({ name }).where(eq(roles.id, id));
      }
      const perms = await rolePermsFor([id]);
      const [updated] = await db
        .select()
        .from(roles)
        .where(eq(roles.id, id))
        .limit(1);
      return serializeRole(updated!, perms.get(id) ?? []);
    },

    async setRolePermissions(id, permissions) {
      const [role] = await db
        .select()
        .from(roles)
        .where(eq(roles.id, id))
        .limit(1);
      if (!role) throw new NotFoundError('Role not found');
      // The preset super_admin role must always retain the full permission set;
      // neutering it (or removing manage_admin_users) could permanently lock
      // platform administration. Block edits to it entirely.
      if (role.tenantId === null && role.key === AdminRole.SuperAdmin) {
        throw new ConflictError(
          'The super_admin role permissions cannot be modified',
        );
      }
      const valid = validatePermissions(permissions);
      const affected = await usersWithRole(id);
      await db.transaction(async (tx) => {
        await tx
          .delete(rolePermissions)
          .where(eq(rolePermissions.roleId, id));
        if (valid.length > 0) {
          await tx.insert(rolePermissions).values(
            valid.map((permissionAction) => ({
              roleId: id,
              permissionAction,
            })),
          );
        }
      });
      // Anyone holding this role had their effective permissions change —
      // invalidate their live tokens so the change takes effect immediately.
      for (const userId of affected) {
        await revokeSessions(userId);
      }
      return serializeRole(role, valid);
    },

    async deleteRole(id) {
      const [role] = await db
        .select()
        .from(roles)
        .where(eq(roles.id, id))
        .limit(1);
      if (!role) throw new NotFoundError('Role not found');
      // Preset global roles are part of the seeded permission model; deleting
      // one would orphan users relying on it. Block it.
      if (role.tenantId === null && PRESET_ROLE_KEYS.has(role.key)) {
        throw new ConflictError('Preset roles cannot be deleted');
      }
      // Block deletion while any user still holds the role.
      const inUse = await db
        .select({ adminUserId: adminUserRoles.adminUserId })
        .from(adminUserRoles)
        .where(eq(adminUserRoles.roleId, id))
        .limit(1);
      if (inUse.length > 0) {
        throw new ConflictError('Role is assigned to users and cannot be deleted');
      }
      await db.delete(roles).where(eq(roles.id, id));
    },
  };
}
