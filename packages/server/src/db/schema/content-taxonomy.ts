/**
 * Content ↔ category and content ↔ tag junction tables (many-to-many).
 *
 * Tenant scope is inherited through the referenced content entry. Deleting an
 * entry, category, or tag cascades to remove the association rows.
 */

import { pgTable, uuid, primaryKey } from 'drizzle-orm/pg-core';
import { contentEntries } from './content-entries.js';
import { categories } from './categories.js';
import { tags } from './tags.js';

export const contentEntryCategories = pgTable(
  'content_entry_categories',
  {
    entryId: uuid('entry_id')
      .notNull()
      .references(() => contentEntries.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.entryId, table.categoryId] })],
);

export const contentEntryTags = pgTable(
  'content_entry_tags',
  {
    entryId: uuid('entry_id')
      .notNull()
      .references(() => contentEntries.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.entryId, table.tagId] })],
);

export type ContentEntryCategory = typeof contentEntryCategories.$inferSelect;
export type ContentEntryTag = typeof contentEntryTags.$inferSelect;
