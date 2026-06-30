/**
 * Public content read service (Task 9.2).
 *
 * Read-only queries for the Public API. Only PUBLISHED content is ever
 * returned. Lookups are tenant-scoped and join the content model so callers can
 * address content by the model's slug + the entry's slug + locale.
 *
 * Access-level enforcement is NOT done here — these functions return the raw
 * published rows; the route layer runs `checkContentAccess` against the viewer
 * and decides what to expose.
 */

import { and, eq, desc, isNull } from 'drizzle-orm';
import { ContentStatus } from '@agentcms/shared';
import type { Database } from '../db/client.js';
import {
  contentEntries,
  contentModels,
  type ContentEntry,
} from '../db/schema/index.js';

/** Default page size for public listings; also the hard upper cap. */
export const PUBLIC_LIST_MAX_PAGE_SIZE = 50;

/** Lists published entries for a site, optionally filtered by model slug. */
export async function listPublished(
  db: Database,
  tenantId: string,
  opts: { modelSlug?: string; limit?: number; offset?: number } = {},
): Promise<ContentEntry[]> {
  const conditions = [
    eq(contentEntries.tenantId, tenantId),
    eq(contentEntries.status, ContentStatus.Published),
    isNull(contentEntries.deletedAt),
  ];
  if (opts.modelSlug) {
    const [model] = await db
      .select({ id: contentModels.id })
      .from(contentModels)
      .where(
        and(
          eq(contentModels.tenantId, tenantId),
          eq(contentModels.slug, opts.modelSlug),
        ),
      )
      .limit(1);
    if (!model) return [];
    conditions.push(eq(contentEntries.modelId, model.id));
  }
  // Bound the scan: clamp to a sane page size so a public read never loads the
  // entire published set into memory.
  const limit = Math.min(
    Math.max(1, opts.limit ?? PUBLIC_LIST_MAX_PAGE_SIZE),
    PUBLIC_LIST_MAX_PAGE_SIZE,
  );
  const offset = Math.max(0, opts.offset ?? 0);
  return db
    .select()
    .from(contentEntries)
    .where(and(...conditions))
    .orderBy(desc(contentEntries.publishedAt))
    .limit(limit)
    .offset(offset);
}

/**
 * Fetches a single published entry by model slug + entry slug + locale.
 *
 * Applies a one-step locale fallback: if no published row exists for the
 * requested `locale`, it retries with `fallbackLocale` (the site's default
 * locale) so a page with no translation degrades to the default language
 * instead of 404ing. Pass the same value for both to disable the fallback.
 * Returns undefined when neither locale has a published match.
 */
export async function getPublishedBySlug(
  db: Database,
  tenantId: string,
  modelSlug: string,
  entrySlug: string,
  locale: string,
  fallbackLocale?: string,
): Promise<ContentEntry | undefined> {
  const lookup = async (loc: string) => {
    const [row] = await db
      .select({ entry: contentEntries })
      .from(contentEntries)
      .innerJoin(contentModels, eq(contentEntries.modelId, contentModels.id))
      .where(
        and(
          eq(contentEntries.tenantId, tenantId),
          eq(contentEntries.status, ContentStatus.Published),
          eq(contentEntries.slug, entrySlug),
          eq(contentEntries.locale, loc),
          isNull(contentEntries.deletedAt),
          eq(contentModels.tenantId, tenantId),
          eq(contentModels.slug, modelSlug),
        ),
      )
      .limit(1);
    return row?.entry;
  };

  const exact = await lookup(locale);
  if (exact) return exact;
  // Fall back to the site default locale (one step, no chain) when set and
  // different from the already-tried locale.
  if (fallbackLocale && fallbackLocale !== locale) {
    return lookup(fallbackLocale);
  }
  return undefined;
}
