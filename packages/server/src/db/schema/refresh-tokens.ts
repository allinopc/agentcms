/**
 * Admin refresh tokens.
 *
 * Refresh tokens use one-time rotation: each use issues a new token and
 * invalidates the old one. Stored as a hash (never plaintext). `family_id`
 * groups a rotation chain so a replayed (already-revoked) token can trigger
 * revocation of the whole family. Force-logout deletes all rows for a user.
 */

import { pgTable, text, timestamp, uuid, index } from 'drizzle-orm/pg-core';
import { primaryId, createdAt } from './_shared.js';
import { adminUsers } from './admin-users.js';

export const adminRefreshTokens = pgTable(
  'admin_refresh_tokens',
  {
    id: primaryId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    /** SHA-256 (or similar) hash of the refresh token; no plaintext stored. */
    tokenHash: text('token_hash').notNull(),
    /** Rotation chain id; reuse detection revokes the whole family. */
    familyId: uuid('family_id').notNull(),
    expiresAt: timestamp('expires_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    /** Set when the token is rotated or revoked; NULL = still active. */
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt(),
  },
  (table) => [
    index('admin_refresh_tokens_user_idx').on(table.userId),
    index('admin_refresh_tokens_family_idx').on(table.familyId),
  ],
);

export type AdminRefreshToken = typeof adminRefreshTokens.$inferSelect;
export type NewAdminRefreshToken = typeof adminRefreshTokens.$inferInsert;
