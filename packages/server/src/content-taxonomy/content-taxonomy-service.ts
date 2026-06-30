/**
 * Content taxonomy associations (Task 8.5 Step 3 + 4).
 *
 * Links content entries to categories and tags (many-to-many) and reads the
 * associations back. Tenant scope is inherited through the content entry; every
 * operation verifies the entry, categories, and tags all belong to the same
 * tenant so associations cannot cross sites.
 *
 * Also provides published-content lookups filtered by category or tag slug,
 * used by the Public API.
 */

import { eq, and, inArray, isNull } from 'drizzle-orm';
import { ContentStatus } from '@agentcms/shared';
import type { Database } from '../db/client.js';
import {
  contentEntries,
  categories,
  tags,
  contentEntryCategories,
  contentEntryTags,
  type Category,
  type Tag,
  type ContentEntry,
} from '../db/schema/index.js';
import { NotFoundError, ValidationError } from '../errors/app-error.js';

/** Loads an entry scoped to the tenant or throws 404. */
async function loadEntry(
  db: Database,
  tenantId: string,
  entryId: string,
): Promise<ContentEntry> {
  const [entry] = await db
    .select()
    .from(contentEntries)
    .where(
      and(
        eq(contentEntries.id, entryId),
        eq(contentEntries.tenantId, tenantId),
        isNull(contentEntries.deletedAt),
      ),
    )
    .limit(1);
  if (!entry) throw new NotFoundError('Content entry not found');
  return entry;
}

/** Verifies every id belongs to the tenant for the given table. */
async function assertOwnedCategories(
  db: Database,
  tenantId: string,
  ids: string[],
): Promise<void> {
  if (ids.length === 0) return;
  const rows = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.tenantId, tenantId), inArray(categories.id, ids)));
  if (rows.length !== new Set(ids).size) {
    throw new ValidationError('Some categories do not belong to this site', {
      categoryIds: ['invalid'],
    });
  }
}

async function assertOwnedTags(
  db: Database,
  tenantId: string,
  ids: string[],
): Promise<void> {
  if (ids.length === 0) return;
  const rows = await db
    .select({ id: tags.id })
    .from(tags)
    .where(and(eq(tags.tenantId, tenantId), inArray(tags.id, ids)));
  if (rows.length !== new Set(ids).size) {
    throw new ValidationError('Some tags do not belong to this site', {
      tagIds: ['invalid'],
    });
  }
}

/** Replaces the entry's category associations with the given set. */
export async function setEntryCategories(
  db: Database,
  tenantId: string,
  entryId: string,
  categoryIds: string[],
): Promise<void> {
  await loadEntry(db, tenantId, entryId);
  const ids = [...new Set(categoryIds)];
  await assertOwnedCategories(db, tenantId, ids);
  await db
    .delete(contentEntryCategories)
    .where(eq(contentEntryCategories.entryId, entryId));
  if (ids.length > 0) {
    await db
      .insert(contentEntryCategories)
      .values(ids.map((categoryId) => ({ entryId, categoryId })));
  }
}

/** Replaces the entry's tag associations with the given set. */
export async function setEntryTags(
  db: Database,
  tenantId: string,
  entryId: string,
  tagIds: string[],
): Promise<void> {
  await loadEntry(db, tenantId, entryId);
  const ids = [...new Set(tagIds)];
  await assertOwnedTags(db, tenantId, ids);
  await db
    .delete(contentEntryTags)
    .where(eq(contentEntryTags.entryId, entryId));
  if (ids.length > 0) {
    await db
      .insert(contentEntryTags)
      .values(ids.map((tagId) => ({ entryId, tagId })));
  }
}

/** Returns the categories associated with an entry. */
export async function getEntryCategories(
  db: Database,
  entryId: string,
): Promise<Category[]> {
  return db
    .select({
      id: categories.id,
      tenantId: categories.tenantId,
      name: categories.name,
      slug: categories.slug,
      parentId: categories.parentId,
      sort: categories.sort,
      enabled: categories.enabled,
      createdAt: categories.createdAt,
      updatedAt: categories.updatedAt,
    })
    .from(contentEntryCategories)
    .innerJoin(categories, eq(contentEntryCategories.categoryId, categories.id))
    .where(eq(contentEntryCategories.entryId, entryId));
}

/** Returns the tags associated with an entry. */
export async function getEntryTags(
  db: Database,
  entryId: string,
): Promise<Tag[]> {
  return db
    .select({
      id: tags.id,
      tenantId: tags.tenantId,
      name: tags.name,
      slug: tags.slug,
      createdAt: tags.createdAt,
    })
    .from(contentEntryTags)
    .innerJoin(tags, eq(contentEntryTags.tagId, tags.id))
    .where(eq(contentEntryTags.entryId, entryId));
}

/**
 * Lists PUBLISHED entries for a tenant, optionally filtered by a category slug
 * or a tag slug. Used by the Public API. Only published content is returned.
 */
export async function listPublishedByTaxonomy(
  db: Database,
  tenantId: string,
  filter: { categorySlug?: string; tagSlug?: string } = {},
): Promise<ContentEntry[]> {
  const conditions = [
    eq(contentEntries.tenantId, tenantId),
    eq(contentEntries.status, ContentStatus.Published),
    isNull(contentEntries.deletedAt),
  ];

  if (filter.categorySlug) {
    const [cat] = await db
      .select({ id: categories.id })
      .from(categories)
      .where(
        and(
          eq(categories.tenantId, tenantId),
          eq(categories.slug, filter.categorySlug),
        ),
      )
      .limit(1);
    if (!cat) return [];
    const rows = await db
      .select({ entryId: contentEntryCategories.entryId })
      .from(contentEntryCategories)
      .where(eq(contentEntryCategories.categoryId, cat.id));
    const entryIds = rows.map((r) => r.entryId);
    if (entryIds.length === 0) return [];
    conditions.push(inArray(contentEntries.id, entryIds));
  }

  if (filter.tagSlug) {
    const [tag] = await db
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.tenantId, tenantId), eq(tags.slug, filter.tagSlug)))
      .limit(1);
    if (!tag) return [];
    const rows = await db
      .select({ entryId: contentEntryTags.entryId })
      .from(contentEntryTags)
      .where(eq(contentEntryTags.tagId, tag.id));
    const entryIds = rows.map((r) => r.entryId);
    if (entryIds.length === 0) return [];
    conditions.push(inArray(contentEntries.id, entryIds));
  }

  return db
    .select()
    .from(contentEntries)
    .where(and(...conditions));
}
