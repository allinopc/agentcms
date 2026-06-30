/**
 * Content models.
 *
 * A content model defines a content type for a site via dynamic field
 * definitions stored as JSONB. `slug` is unique per tenant (different sites may
 * reuse the same slug). Field definitions are validated in the service layer
 * against the 9 supported field types.
 */

import {
  pgTable,
  text,
  uuid,
  jsonb,
  boolean,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { primaryId, createdAt, updatedAt } from './_shared.js';
import { tenants } from './tenants.js';

/** Shape of a single field definition stored in the `fields` JSONB array. */
export interface ContentFieldDefinition {
  /** Stable field key, unique within the model. */
  key: string;
  /** Human label (admin UI). */
  label: string;
  /** One of ContentFieldType values. */
  type: string;
  required?: boolean;
  /** select: option values. */
  options?: string[];
  /** relation: target content model id. */
  targetModelId?: string;
}

export const contentModels = pgTable(
  'content_models',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    /** Dynamic field definitions (array of ContentFieldDefinition). */
    fields: jsonb('fields')
      .$type<ContentFieldDefinition[]>()
      .notNull()
      .default([]),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('content_models_tenant_slug_unique').on(
      table.tenantId,
      table.slug,
    ),
  ],
);

export type ContentModel = typeof contentModels.$inferSelect;
export type NewContentModel = typeof contentModels.$inferInsert;
