/**
 * Content versions.
 *
 * Append-only snapshots captured before/at each significant content action
 * (initial create, update, submit_review, publish). Enables version history
 * and rollback. Carries `tenant_id` for isolation and records the actor.
 */

import { pgTable, text, uuid, jsonb, index } from 'drizzle-orm/pg-core';
import { primaryId, createdAt } from './_shared.js';
import { tenants } from './tenants.js';
import { contentEntries } from './content-entries.js';

/** Version action kinds. */
export const ContentVersionAction = {
  Initial: 'initial',
  Update: 'update',
  SubmitReview: 'submit_review',
  Publish: 'publish',
} as const;
export type ContentVersionAction =
  (typeof ContentVersionAction)[keyof typeof ContentVersionAction];

export const contentVersions = pgTable(
  'content_versions',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    entryId: uuid('entry_id')
      .notNull()
      .references(() => contentEntries.id, { onDelete: 'cascade' }),
    /** initial | update | submit_review | publish */
    action: text('action').notNull(),
    /** Full entry snapshot at the time of the action. */
    snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
    /** admin | frontend_user | agent */
    actorType: text('actor_type').notNull(),
    actorId: uuid('actor_id'),
    createdAt: createdAt(),
  },
  (table) => [index('content_versions_entry_idx').on(table.entryId)],
);

export type ContentVersion = typeof contentVersions.$inferSelect;
export type NewContentVersion = typeof contentVersions.$inferInsert;
