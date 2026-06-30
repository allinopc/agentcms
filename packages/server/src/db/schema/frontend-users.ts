/**
 * Frontend (site) users.
 *
 * End users of a site. Phase-1 implements only the base fields needed for the
 * minimal login flow and content access checks. `email`, `phone`, and
 * `username` are each unique per tenant (different sites may reuse a value).
 */

import {
  pgTable,
  text,
  uuid,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { primaryId, createdAt } from './_shared.js';
import { tenants } from './tenants.js';
import { UserStatus } from '@agentcms/shared';

export const frontendUsers = pgTable(
  'frontend_users',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    nickname: text('nickname'),
    username: text('username'),
    email: text('email'),
    phone: text('phone'),
    passwordHash: text('password_hash').notNull(),
    avatar: text('avatar'),
    /** active | disabled | pending_verification */
    status: text('status').notNull().default(UserStatus.Active),
    lastLoginAt: timestamp('last_login_at', {
      withTimezone: true,
      mode: 'date',
    }),
    createdAt: createdAt(),
  },
  (table) => [
    // Per-tenant uniqueness. NULLs are allowed (a user may register with only
    // an email or only a phone); Postgres treats NULLs as distinct.
    uniqueIndex('frontend_users_tenant_email_unique').on(
      table.tenantId,
      table.email,
    ),
    uniqueIndex('frontend_users_tenant_phone_unique').on(
      table.tenantId,
      table.phone,
    ),
    uniqueIndex('frontend_users_tenant_username_unique').on(
      table.tenantId,
      table.username,
    ),
  ],
);

export type FrontendUser = typeof frontendUsers.$inferSelect;
export type NewFrontendUser = typeof frontendUsers.$inferInsert;
