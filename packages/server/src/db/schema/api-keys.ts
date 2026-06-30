/**
 * Agent API keys.
 *
 * Stores only a hash of the key (plaintext shown once at creation). `scope`
 * lists the Agent actions the key may perform; it must contain ONLY allowed
 * Agent actions (validated via shared `isValidAgentScope` — forbidden actions
 * like publish/delete/modify_* are rejected at creation).
 */

import {
  pgTable,
  text,
  uuid,
  timestamp,
  boolean,
  jsonb,
  index,
} from 'drizzle-orm/pg-core';
import { primaryId, createdAt } from './_shared.js';
import { tenants } from './tenants.js';

export const apiKeys = pgTable(
  'api_keys',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Hash of the API key; plaintext is never stored. */
    keyHash: text('key_hash').notNull(),
    /** Allowed Agent action keys (subset of AgentAllowedAction). */
    scope: jsonb('scope').$type<string[]>().notNull().default([]),
    /** Active flag; disabling blocks the key without deleting history. */
    enabled: boolean('enabled').notNull().default(true),
    lastUsedAt: timestamp('last_used_at', {
      withTimezone: true,
      mode: 'date',
    }),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt(),
  },
  (table) => [index('api_keys_tenant_idx').on(table.tenantId)],
);

export type ApiKey = typeof apiKeys.$inferSelect;
export type NewApiKey = typeof apiKeys.$inferInsert;
