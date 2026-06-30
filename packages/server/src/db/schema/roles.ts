/**
 * Roles and the configurable role→permission model.
 *
 * Roles are NOT fixed permission sets. A role maps to a list of permission
 * actions via `role_permissions`, so admins can create roles and customize
 * granted actions (including publish). Preset roles seed reasonable defaults
 * but remain editable.
 *
 * `roles.tenant_id` is nullable: NULL = global role available to all sites.
 * Junction tables (`admin_user_roles`, `admin_user_sites`) inherit tenant scope
 * through their parent entities.
 */

import {
  pgTable,
  text,
  uuid,
  primaryKey,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { primaryId, createdAt } from './_shared.js';
import { tenants } from './tenants.js';
import { adminUsers } from './admin-users.js';

export const roles = pgTable(
  'roles',
  {
    id: primaryId(),
    /** NULL = global role (applies across all sites). */
    tenantId: uuid('tenant_id').references(() => tenants.id, {
      onDelete: 'cascade',
    }),
    /** Stable role key, e.g. "super_admin", "editor", or a custom slug. */
    key: text('key').notNull(),
    name: text('name').notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    // Role key is unique per tenant; a NULL tenant participates as its own
    // group, so a global "editor" and a tenant-scoped "editor" can coexist.
    uniqueIndex('roles_tenant_key_unique').on(table.tenantId, table.key),
  ],
);

/**
 * Role → permission action mapping. One row per granted action. Permission
 * checks query this table dynamically; nothing is hardcoded.
 */
export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    /** Permission action key (see permissions module / shared constants). */
    permissionAction: text('permission_action').notNull(),
  },
  (table) => [primaryKey({ columns: [table.roleId, table.permissionAction] })],
);

/** Admin user → role assignment (many-to-many). */
export const adminUserRoles = pgTable(
  'admin_user_roles',
  {
    adminUserId: uuid('admin_user_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.adminUserId, table.roleId] })],
);

/**
 * Admin user → site access (many-to-many). Which sites a non-platform admin
 * may access. Platform super admins (NULL tenant) are not constrained here.
 */
export const adminUserSites = pgTable(
  'admin_user_sites',
  {
    adminUserId: uuid('admin_user_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.adminUserId, table.tenantId] })],
);

export type Role = typeof roles.$inferSelect;
export type NewRole = typeof roles.$inferInsert;
export type RolePermission = typeof rolePermissions.$inferSelect;
export type AdminUserRole = typeof adminUserRoles.$inferSelect;
export type AdminUserSite = typeof adminUserSites.$inferSelect;
