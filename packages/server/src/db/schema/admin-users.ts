/**
 * Admin (backend) users.
 *
 * `tenant_id` is nullable: NULL marks a platform-level super admin who belongs
 * to no single site and can manage all sites (cross-site ability is enforced
 * through permission checks, not by bypassing tenant isolation). Email is
 * globally unique across the platform.
 */

import {
  pgTable,
  text,
  timestamp,
  uuid,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { primaryId, createdAt } from './_shared.js';
import { tenants } from './tenants.js';
import { UserStatus } from '@agentcms/shared';

export const adminUsers = pgTable(
  'admin_users',
  {
    id: primaryId(),
    /** NULL = platform-level super admin (no single-site ownership). */
    tenantId: uuid('tenant_id').references(() => tenants.id, {
      onDelete: 'cascade',
    }),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    displayName: text('display_name'),
    /** active | disabled | pending_verification */
    status: text('status').notNull().default(UserStatus.Active),
    lastLoginAt: timestamp('last_login_at', {
      withTimezone: true,
      mode: 'date',
    }),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex('admin_users_email_unique').on(table.email)],
);

export type AdminUser = typeof adminUsers.$inferSelect;
export type NewAdminUser = typeof adminUsers.$inferInsert;
