/**
 * Media assets (Phase 5).
 *
 * One row per uploaded file, scoped to a site. The bytes live in the storage
 * provider (local disk in dev, R2 later); this table holds only metadata plus
 * the provider `storageKey`. The public URL is derived from the key, not
 * stored. `uploadedById` carries no FK so both admins and Agents can own a row.
 */

import { pgTable, text, uuid, integer, index } from 'drizzle-orm/pg-core';
import { primaryId, createdAt } from './_shared.js';
import { tenants } from './tenants.js';

export const media = pgTable(
  'media',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    filename: text('filename').notNull(),
    storageKey: text('storage_key').notNull().unique(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    uploadedByType: text('uploaded_by_type').notNull(),
    uploadedById: uuid('uploaded_by_id'),
    createdAt: createdAt(),
  },
  (table) => [index('media_tenant_idx').on(table.tenantId)],
);

export type Media = typeof media.$inferSelect;
export type NewMedia = typeof media.$inferInsert;
