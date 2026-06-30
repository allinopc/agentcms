/**
 * Content entries.
 *
 * One row per locale version of a piece of content. Different language versions
 * of the same content share an `entry_group_id`; each locale is an independent
 * record (own id, status, review flow). `(entry_group_id, locale)` is unique.
 *
 * Workflow status (draft → review → published → archived) and review status
 * are tracked separately. Access level controls public visibility.
 */

import {
  pgTable,
  text,
  uuid,
  jsonb,
  timestamp,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import { primaryId, createdAt, updatedAt } from './_shared.js';
import { tenants } from './tenants.js';
import { contentModels } from './content-models.js';
import {
  ContentStatus,
  ReviewStatus,
  ContentAccessLevel,
} from '@agentcms/shared';

export const contentEntries = pgTable(
  'content_entries',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    modelId: uuid('model_id')
      .notNull()
      .references(() => contentModels.id, { onDelete: 'cascade' }),
    /** Shared across locale versions of the same logical content. */
    entryGroupId: uuid('entry_group_id').notNull(),
    title: text('title').notNull(),
    slug: text('slug').notNull(),
    locale: text('locale').notNull(),
    /** Field values keyed by field definition key. */
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    /** draft | review | published | archived */
    status: text('status').notNull().default(ContentStatus.Draft),
    /** not_submitted | pending | approved | rejected */
    reviewStatus: text('review_status')
      .notNull()
      .default(ReviewStatus.NotSubmitted),
    /** public | login_required | member | specific_plan | paid | password */
    accessLevel: text('access_level')
      .notNull()
      .default(ContentAccessLevel.Public),
    /** Hash of the access password when accessLevel = password. */
    accessPasswordHash: text('access_password_hash'),
    /** Required membership plan when accessLevel = specific_plan (Phase 3).
     * Not FK-constrained to avoid a hard schema cross-dependency; the service
     * layer validates the target plan exists in the same tenant. */
    requiredPlanId: uuid('required_plan_id'),
    /** Author (admin user id or agent-attributed id); not FK-constrained to
     * keep agent-authored entries flexible. */
    authorId: uuid('author_id'),
    /** When set (and in the future), a scheduler publishes the entry at this
     * time. Cleared once published. Null means no scheduled publish. */
    scheduledAt: timestamp('scheduled_at', {
      withTimezone: true,
      mode: 'date',
    }),
    publishedAt: timestamp('published_at', {
      withTimezone: true,
      mode: 'date',
    }),
    /** Soft-delete tombstone. Null = live; set = deleted but recoverable. Reads
     * filter on `deleted_at IS NULL`; versions are preserved so a delete can be
     * restored. This is the recovery net for agent/admin deletes. */
    deletedAt: timestamp('deleted_at', {
      withTimezone: true,
      mode: 'date',
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    // Same logical content cannot have two records for one locale.
    uniqueIndex('content_entries_group_locale_unique').on(
      table.entryGroupId,
      table.locale,
    ),
    index('content_entries_tenant_idx').on(table.tenantId),
    index('content_entries_model_idx').on(table.modelId),
  ],
);

export type ContentEntry = typeof contentEntries.$inferSelect;
export type NewContentEntry = typeof contentEntries.$inferInsert;
