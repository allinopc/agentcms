/**
 * Content version service.
 *
 * Append-only snapshots of a content entry captured at each significant action
 * (initial create, update, submit_review, publish). Snapshots store the full
 * entry state so history can be inspected and (later) rolled back. Tenant id is
 * carried for isolation; the actor who triggered the action is recorded.
 */

import { eq, asc, and } from 'drizzle-orm';
import { ActorType } from '@agentcms/shared';
import type { DbExecutor } from '../db/client.js';
import {
  contentVersions,
  type ContentVersion,
  type ContentEntry,
} from '../db/schema/index.js';
import { ContentVersionAction } from '../db/schema/content-versions.js';

export interface RecordVersionInput {
  tenantId: string;
  entryId: string;
  action: ContentVersionAction;
  /** Full entry snapshot at the time of the action. */
  snapshot: Record<string, unknown>;
  actorType: ActorType;
  actorId: string | null;
}

export interface ContentVersionService {
  record(input: RecordVersionInput): Promise<ContentVersion>;
  listByEntry(entryId: string): Promise<ContentVersion[]>;
  /** Fetches one version, scoped to a tenant (cross-tenant → undefined). */
  getById(
    tenantId: string,
    versionId: string,
  ): Promise<ContentVersion | undefined>;
}

/** Serializes an entry row into a plain snapshot object. */
export function snapshotEntry(entry: ContentEntry): Record<string, unknown> {
  return {
    id: entry.id,
    tenantId: entry.tenantId,
    modelId: entry.modelId,
    entryGroupId: entry.entryGroupId,
    title: entry.title,
    slug: entry.slug,
    locale: entry.locale,
    data: entry.data,
    status: entry.status,
    reviewStatus: entry.reviewStatus,
    accessLevel: entry.accessLevel,
    publishedAt: entry.publishedAt ? entry.publishedAt.toISOString() : null,
  };
}

/** Builds the content version service bound to a database (or transaction). */
export function createContentVersionService(
  db: DbExecutor,
): ContentVersionService {
  return {
    async record(input) {
      const [row] = await db
        .insert(contentVersions)
        .values({
          tenantId: input.tenantId,
          entryId: input.entryId,
          action: input.action,
          snapshot: input.snapshot,
          actorType: input.actorType,
          actorId: input.actorId ?? null,
        })
        .returning();
      return row!;
    },

    async listByEntry(entryId) {
      return db
        .select()
        .from(contentVersions)
        .where(eq(contentVersions.entryId, entryId))
        .orderBy(asc(contentVersions.createdAt));
    },

    async getById(tenantId, versionId) {
      const [row] = await db
        .select()
        .from(contentVersions)
        .where(
          and(
            eq(contentVersions.id, versionId),
            eq(contentVersions.tenantId, tenantId),
          ),
        )
        .limit(1);
      return row;
    },
  };
}
