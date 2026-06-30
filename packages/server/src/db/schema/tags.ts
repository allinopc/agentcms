/**
 * Tags.
 *
 * Flat labels per site. `slug` is unique per tenant. Cross-tenant tags are
 * never visible.
 */

import { pgTable, text, uuid, uniqueIndex } from 'drizzle-orm/pg-core';
import { primaryId, createdAt } from './_shared.js';
import { tenants } from './tenants.js';

export const tags = pgTable(
  'tags',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex('tags_tenant_slug_unique').on(table.tenantId, table.slug),
  ],
);

export type Tag = typeof tags.$inferSelect;
export type NewTag = typeof tags.$inferInsert;
