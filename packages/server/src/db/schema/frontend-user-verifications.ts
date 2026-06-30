/**
 * Frontend user verification tokens (Phase 2).
 *
 * Backs email verification, phone verification, and password reset for site
 * users. Only a salted/hashed token is stored — the plaintext is shown to the
 * user (delivered via the Notifier) exactly once. Tokens are single-use
 * (`consumed_at`) and time-bound (`expires_at`); the `type` discriminates
 * intent so a reset token can never activate an account and vice versa.
 *
 * Tenant-scoped: every row carries `tenant_id` (inherited from the user's site)
 * so lookups never cross sites.
 */

import { pgTable, text, timestamp, uuid, index } from 'drizzle-orm/pg-core';
import { primaryId, createdAt } from './_shared.js';
import { tenants } from './tenants.js';
import { frontendUsers } from './frontend-users.js';

export const frontendUserVerifications = pgTable(
  'frontend_user_verifications',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => frontendUsers.id, { onDelete: 'cascade' }),
    /** email_verify | phone_verify | password_reset */
    type: text('type').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    consumedAt: timestamp('consumed_at', {
      withTimezone: true,
      mode: 'date',
    }),
    createdAt: createdAt(),
  },
  (table) => [
    index('frontend_user_verifications_user_idx').on(table.userId),
    index('frontend_user_verifications_tenant_idx').on(table.tenantId),
  ],
);

export type FrontendUserVerification =
  typeof frontendUserVerifications.$inferSelect;
export type NewFrontendUserVerification =
  typeof frontendUserVerifications.$inferInsert;
