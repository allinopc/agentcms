/**
 * Frontend user refresh tokens.
 *
 * Same one-time-rotation design as admin refresh tokens (hash stored,
 * `family_id` for reuse detection, per-user bulk revoke for force logout), but
 * scoped to frontend (site) users.
 */

import { pgTable, text, timestamp, uuid, index } from 'drizzle-orm/pg-core';
import { primaryId, createdAt } from './_shared.js';
import { frontendUsers } from './frontend-users.js';

export const frontendUserRefreshTokens = pgTable(
  'frontend_user_refresh_tokens',
  {
    id: primaryId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => frontendUsers.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    familyId: uuid('family_id').notNull(),
    expiresAt: timestamp('expires_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt(),
  },
  (table) => [
    index('frontend_user_refresh_tokens_user_idx').on(table.userId),
    index('frontend_user_refresh_tokens_family_idx').on(table.familyId),
  ],
);

export type FrontendUserRefreshToken =
  typeof frontendUserRefreshTokens.$inferSelect;
export type NewFrontendUserRefreshToken =
  typeof frontendUserRefreshTokens.$inferInsert;
