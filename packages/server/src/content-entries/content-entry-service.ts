/**
 * Content entry service — draft/review/publish lifecycle (phase 1).
 *
 * Responsibilities:
 *  - createDraft: create a content entry bound to a model, status=draft,
 *    review_status=not_submitted, validating `data` against the model fields.
 *  - updateDraft: edit an entry's title/slug/data, allowed only while the entry
 *    is editable (draft or rejected). Published entries are not directly edited
 *    in phase 1.
 *  - submitForReview: draft → review_status=pending (status stays draft; not
 *    published).
 *  - publish: gated by caller permission (the route enforces publish_content);
 *    sets status=published, review_status=approved, stamps published_at.
 *
 * Every write records a content version snapshot and an operation log entry.
 * Tenant scope is always enforced: cross-tenant entries are invisible (404).
 */

import { eq, and, desc, lte, isNull, isNotNull, count as sqlCount } from 'drizzle-orm';
import {
  ActorType,
  ContentStatus,
  ReviewStatus,
  ContentAccessLevel,
  validateContentData,
} from '@agentcms/shared';
import type { Database, DbExecutor } from '../db/client.js';
import {
  contentEntries,
  contentModels,
  type ContentEntry,
} from '../db/schema/index.js';
import { ContentVersionAction } from '../db/schema/content-versions.js';
import {
  ValidationError,
  NotFoundError,
  ConflictError,
} from '../errors/app-error.js';
import {
  createContentVersionService,
  snapshotEntry,
  type ContentVersionService,
} from '../content-versions/content-version-service.js';
import {
  createOperationLogService,
  type OperationLogService,
} from '../operation-logs/operation-log-service.js';

/** Slug must be URL-safe: lowercase alnum + hyphens. */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const ACCESS_LEVELS = new Set<string>(Object.values(ContentAccessLevel));

/** Statuses a regular author may edit. */
const EDITABLE_STATUSES = new Set<string>([
  ContentStatus.Draft,
  // A rejected entry stays in `draft` status with review_status=rejected, so
  // editability is also allowed when review was rejected (handled below).
]);

export interface Actor {
  actorType: ActorType;
  actorId: string | null;
}

export interface CreateDraftInput {
  tenantId: string;
  modelId: string;
  title: string;
  slug: string;
  locale?: string;
  data?: Record<string, unknown>;
  accessLevel?: string;
  actor: Actor;
}

export interface UpdateDraftInput {
  tenantId: string;
  entryId: string;
  title?: string;
  slug?: string;
  data?: Record<string, unknown>;
  accessLevel?: string;
  actor: Actor;
}

export interface ContentEntryServiceDeps {
  versions?: ContentVersionService;
  logs?: OperationLogService;
}

export interface ContentEntryService {
  createDraft(input: CreateDraftInput): Promise<ContentEntry>;
  updateDraft(input: UpdateDraftInput): Promise<ContentEntry>;
  submitForReview(
    tenantId: string,
    entryId: string,
    actor: Actor,
  ): Promise<ContentEntry>;
  publish(
    tenantId: string,
    entryId: string,
    actor: Actor,
  ): Promise<ContentEntry>;
  schedulePublish(
    tenantId: string,
    entryId: string,
    scheduledAt: Date,
    actor: Actor,
  ): Promise<ContentEntry>;
  cancelSchedule(
    tenantId: string,
    entryId: string,
    actor: Actor,
  ): Promise<ContentEntry>;
  /**
   * Publishes every draft whose scheduled_at is due (<= now). Returns the ids
   * published. Intended to be called periodically by the scheduler loop.
   */
  publishDueEntries(now: Date): Promise<string[]>;
  getById(tenantId: string, entryId: string): Promise<ContentEntry | undefined>;
  /**
   * Soft-deletes an entry (tenant-scoped): tombstones the row via deleted_at so
   * its version history survives and it can be restored. Reads filter on
   * deleted_at IS NULL. Records an audit log entry.
   */
  deleteEntry(tenantId: string, entryId: string, actor: Actor): Promise<void>;
  /** Restores a soft-deleted entry (clears the tombstone). 404 if not found,
   * 409 if the entry is not currently deleted. */
  restoreEntry(
    tenantId: string,
    entryId: string,
    actor: Actor,
  ): Promise<ContentEntry>;
  /** Lists soft-deleted entries for the tenant (the trash), newest first. */
  listDeleted(tenantId: string): Promise<ContentEntry[]>;
  list(
    tenantId: string,
    filter?: {
      modelId?: string;
      status?: string;
      page?: number;
      pageSize?: number;
    },
  ): Promise<{ items: ContentEntry[]; total: number }>;
}

/**
 * Builds the content entry service. Version/log services default to fresh
 * instances bound to the same db; tests may inject their own.
 */
export function createContentEntryService(
  db: Database,
  deps: ContentEntryServiceDeps = {},
): ContentEntryService {
  const logs = deps.logs ?? createOperationLogService(db);

  /**
   * Version/log recorders bound to a specific executor (root db or an open
   * transaction). When the caller injected custom deps (e.g. capturing fakes in
   * tests) those are honored as-is; otherwise fresh services bound to the
   * transaction are used so the entry write + version + log commit atomically.
   */
  function recordersFor(exec: DbExecutor) {
    return {
      versions: deps.versions ?? createContentVersionService(exec),
      logs: deps.logs ?? createOperationLogService(exec),
    };
  }

  /** Loads a model in the tenant or throws 404. */
  async function loadModel(tenantId: string, modelId: string) {
    const [model] = await db
      .select()
      .from(contentModels)
      .where(
        and(
          eq(contentModels.id, modelId),
          eq(contentModels.tenantId, tenantId),
        ),
      )
      .limit(1);
    if (!model) throw new NotFoundError('Content model not found');
    return model;
  }

  /** Loads an entry scoped to the tenant or throws 404. Excludes soft-deleted. */
  async function loadEntry(tenantId: string, entryId: string) {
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

  function isEditable(entry: ContentEntry): boolean {
    if (entry.status === ContentStatus.Draft) {
      // Editable while drafting OR after a rejection.
      return (
        entry.reviewStatus === ReviewStatus.NotSubmitted ||
        entry.reviewStatus === ReviewStatus.Rejected ||
        entry.reviewStatus === ReviewStatus.Pending
      );
    }
    return EDITABLE_STATUSES.has(entry.status);
  }

  return {
    async createDraft(input) {
      const title = input.title?.trim() ?? '';
      const slug = input.slug?.trim() ?? '';
      const locale = input.locale?.trim() || 'default';
      const data = input.data ?? {};

      const details: Record<string, string[]> = {};
      if (!title) details.title = ['required'];
      if (!slug) details.slug = ['required'];
      else if (!SLUG_RE.test(slug)) details.slug = ['invalid_format'];
      if (input.accessLevel !== undefined && !ACCESS_LEVELS.has(input.accessLevel)) {
        details.accessLevel = ['invalid'];
      }
      if (Object.keys(details).length > 0) {
        throw new ValidationError('Invalid content entry payload', details);
      }

      const model = await loadModel(input.tenantId, input.modelId);
      const dataResult = validateContentData(model.fields, data);
      if (!dataResult.ok) {
        throw new ValidationError('Invalid content data', {
          data: dataResult.errors.map((e) => e.message),
        });
      }

      let entry: ContentEntry;
      try {
        entry = await db.transaction(async (tx) => {
          const [row] = await tx
            .insert(contentEntries)
            .values({
              tenantId: input.tenantId,
              modelId: input.modelId,
              entryGroupId: crypto.randomUUID(),
              title,
              slug,
              locale,
              data,
              status: ContentStatus.Draft,
              reviewStatus: ReviewStatus.NotSubmitted,
              ...(input.accessLevel !== undefined
                ? { accessLevel: input.accessLevel }
                : {}),
              authorId: input.actor.actorId,
            })
            .returning();
          const created = row!;
          const rec = recordersFor(tx);
          await rec.versions.record({
            tenantId: created.tenantId,
            entryId: created.id,
            action: ContentVersionAction.Initial,
            snapshot: snapshotEntry(created),
            actorType: input.actor.actorType,
            actorId: input.actor.actorId,
          });
          await rec.logs.record({
            tenantId: created.tenantId,
            actorType: input.actor.actorType,
            actorId: input.actor.actorId,
            action: 'content.create_draft',
            resourceType: 'content_entry',
            resourceId: created.id,
            result: 'success',
          });
          return created;
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ConflictError(
            'A content entry with this group/locale already exists',
          );
        }
        throw err;
      }
      return entry;
    },

    async updateDraft(input) {
      const entry = await loadEntry(input.tenantId, input.entryId);
      if (!isEditable(entry)) {
        throw new ConflictError(
          `Content in status "${entry.status}" cannot be edited`,
        );
      }

      const model = await loadModel(entry.tenantId, entry.modelId);
      const nextData = input.data ?? entry.data;
      const dataResult = validateContentData(model.fields, nextData);
      if (!dataResult.ok) {
        throw new ValidationError('Invalid content data', {
          data: dataResult.errors.map((e) => e.message),
        });
      }

      const nextTitle =
        input.title !== undefined ? input.title.trim() : entry.title;
      const nextSlug =
        input.slug !== undefined ? input.slug.trim() : entry.slug;
      if (!nextTitle) {
        throw new ValidationError('Invalid content entry payload', {
          title: ['required'],
        });
      }
      // Validate slug format only when the caller actually changed it; existing
      // rows may predate the current SLUG_RE and must remain editable.
      if (input.slug !== undefined && !SLUG_RE.test(nextSlug)) {
        throw new ValidationError('Invalid content entry payload', {
          slug: ['invalid_format'],
        });
      }
      if (
        input.accessLevel !== undefined &&
        !ACCESS_LEVELS.has(input.accessLevel)
      ) {
        throw new ValidationError('Invalid content entry payload', {
          accessLevel: ['invalid'],
        });
      }

      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(contentEntries)
          .set({
            title: nextTitle,
            slug: nextSlug,
            data: nextData,
            updatedAt: new Date(),
            ...(input.accessLevel !== undefined
              ? { accessLevel: input.accessLevel }
              : {}),
            // Editing a scheduled draft cancels its pending auto-publish — the
            // content changed, so the old schedule should not silently fire.
            ...(entry.scheduledAt !== null ? { scheduledAt: null } : {}),
            // Editing content that is already awaiting review pulls it back to
            // NotSubmitted: the reviewer must not approve a version that was
            // silently changed after submission. The author re-submits when
            // the edits are done.
            ...(entry.reviewStatus === ReviewStatus.Pending
              ? { reviewStatus: ReviewStatus.NotSubmitted }
              : {}),
          })
          .where(eq(contentEntries.id, entry.id))
          .returning();
        const next = row!;
        const rec = recordersFor(tx);
        await rec.versions.record({
          tenantId: next.tenantId,
          entryId: next.id,
          action: ContentVersionAction.Update,
          snapshot: snapshotEntry(next),
          actorType: input.actor.actorType,
          actorId: input.actor.actorId,
        });
        await rec.logs.record({
          tenantId: next.tenantId,
          actorType: input.actor.actorType,
          actorId: input.actor.actorId,
          action: 'content.update_draft',
          resourceType: 'content_entry',
          resourceId: next.id,
          result: 'success',
        });
        return next;
      });
      return updated;
    },

    async submitForReview(tenantId, entryId, actor) {
      const entry = await loadEntry(tenantId, entryId);
      if (entry.status !== ContentStatus.Draft) {
        throw new ConflictError(
          `Only draft content can be submitted for review (status: ${entry.status})`,
        );
      }

      return db.transaction(async (tx) => {
        const [row] = await tx
          .update(contentEntries)
          .set({ reviewStatus: ReviewStatus.Pending, updatedAt: new Date() })
          .where(eq(contentEntries.id, entry.id))
          .returning();
        const updated = row!;
        const rec = recordersFor(tx);
        await rec.versions.record({
          tenantId: updated.tenantId,
          entryId: updated.id,
          action: ContentVersionAction.SubmitReview,
          snapshot: snapshotEntry(updated),
          actorType: actor.actorType,
          actorId: actor.actorId,
        });
        await rec.logs.record({
          tenantId: updated.tenantId,
          actorType: actor.actorType,
          actorId: actor.actorId,
          action: 'content.submit_review',
          resourceType: 'content_entry',
          resourceId: updated.id,
          result: 'success',
        });
        return updated;
      });
    },

    async publish(tenantId, entryId, actor) {
      const entry = await loadEntry(tenantId, entryId);
      // Already-published is a no-op masquerading as success and re-stamps
      // publishedAt; reject it so re-publish doesn't silently move the date.
      if (entry.status === ContentStatus.Published) {
        throw new ConflictError('Content is already published');
      }
      // Phase 1: publishing is a manual approval+publish in one step. The route
      // gate (publish_content) ensures only authorized admins reach here.
      const publishedAt = new Date();
      return db.transaction(async (tx) => {
        const [row] = await tx
          .update(contentEntries)
          .set({
            status: ContentStatus.Published,
            reviewStatus: ReviewStatus.Approved,
            publishedAt,
            updatedAt: new Date(),
            // Manual publish supersedes any pending schedule.
            scheduledAt: null,
          })
          .where(eq(contentEntries.id, entry.id))
          .returning();
        const updated = row!;
        const rec = recordersFor(tx);
        await rec.versions.record({
          tenantId: updated.tenantId,
          entryId: updated.id,
          action: ContentVersionAction.Publish,
          snapshot: snapshotEntry(updated),
          actorType: actor.actorType,
          actorId: actor.actorId,
        });
        await rec.logs.record({
          tenantId: updated.tenantId,
          actorType: actor.actorType,
          actorId: actor.actorId,
          action: 'content.publish',
          resourceType: 'content_entry',
          resourceId: updated.id,
          result: 'success',
        });
        return updated;
      });
    },

    async schedulePublish(tenantId, entryId, scheduledAt, actor) {
      const entry = await loadEntry(tenantId, entryId);
      if (entry.status !== ContentStatus.Draft) {
        throw new ConflictError(
          `Only draft content can be scheduled (status: ${entry.status})`,
        );
      }
      if (Number.isNaN(scheduledAt.getTime())) {
        throw new ValidationError('Invalid schedule payload', {
          scheduledAt: ['invalid'],
        });
      }
      // A schedule in the past would publish on the very next poll, defeating
      // the purpose and surprising the author. Require a future timestamp.
      if (scheduledAt.getTime() <= Date.now()) {
        throw new ValidationError('Invalid schedule payload', {
          scheduledAt: ['must_be_future'],
        });
      }

      const [updated] = await db
        .update(contentEntries)
        .set({ scheduledAt })
        .where(eq(contentEntries.id, entry.id))
        .returning();

      await logs.record({
        tenantId: updated!.tenantId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        action: 'content.schedule_publish',
        resourceType: 'content_entry',
        resourceId: updated!.id,
        result: 'success',
      });
      return updated!;
    },

    async cancelSchedule(tenantId, entryId, actor) {
      const entry = await loadEntry(tenantId, entryId);
      const [updated] = await db
        .update(contentEntries)
        .set({ scheduledAt: null })
        .where(eq(contentEntries.id, entry.id))
        .returning();

      await logs.record({
        tenantId: updated!.tenantId,
        actorType: actor.actorType,
        actorId: actor.actorId,
        action: 'content.cancel_schedule',
        resourceType: 'content_entry',
        resourceId: updated!.id,
        result: 'success',
      });
      return updated!;
    },

    async publishDueEntries(now) {
      // Find draft entries whose scheduled time has arrived. Cross-tenant by
      // design — the scheduler runs system-wide, not per request.
      const due = await db
        .select({ id: contentEntries.id })
        .from(contentEntries)
        .where(
          and(
            eq(contentEntries.status, ContentStatus.Draft),
            isNotNull(contentEntries.scheduledAt),
            lte(contentEntries.scheduledAt, now),
            isNull(contentEntries.deletedAt),
          ),
        );

      const published: string[] = [];
      for (const { id } of due) {
        try {
          // Claim + publish atomically. The WHERE re-asserts the draft +
          // still-due conditions so a concurrent scheduler instance (or a
          // manual publish / edit that cleared the schedule between the select
          // and now) cannot cause a double publish: only the instance whose
          // UPDATE actually matches a row gets the returned entry.
          const claimed = await db.transaction(async (tx) => {
            const [row] = await tx
              .update(contentEntries)
              .set({
                status: ContentStatus.Published,
                reviewStatus: ReviewStatus.Approved,
                publishedAt: now,
                scheduledAt: null,
              })
              .where(
                and(
                  eq(contentEntries.id, id),
                  eq(contentEntries.status, ContentStatus.Draft),
                  isNotNull(contentEntries.scheduledAt),
                  lte(contentEntries.scheduledAt, now),
                ),
              )
              .returning();
            // Lost the claim race (already published/edited) — nothing to do.
            if (!row) return undefined;
            const rec = recordersFor(tx);
            await rec.versions.record({
              tenantId: row.tenantId,
              entryId: row.id,
              action: ContentVersionAction.Publish,
              snapshot: snapshotEntry(row),
              // Scheduled publish has no human actor; attribute to the system.
              actorType: ActorType.Agent,
              actorId: null,
            });
            await rec.logs.record({
              tenantId: row.tenantId,
              actorType: ActorType.Agent,
              actorId: null,
              action: 'content.publish',
              resourceType: 'content_entry',
              resourceId: row.id,
              result: 'success',
            });
            return row;
          });
          if (claimed) published.push(claimed.id);
        } catch (err) {
          // One entry failing must not abort the rest of the batch. Record the
          // failure to the audit log (best effort) and continue.
          try {
            await logs.record({
              tenantId: null,
              actorType: ActorType.Agent,
              actorId: null,
              action: 'content.publish',
              resourceType: 'content_entry',
              resourceId: id,
              result: 'failure',
              metadata: { error: getErrorMessage(err) },
            });
          } catch {
            // Audit logging itself failed — swallow; the scheduler must survive.
          }
        }
      }
      return published;
    },

    async getById(tenantId, entryId) {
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
      return entry;
    },

    async deleteEntry(tenantId, entryId, actor) {
      // loadEntry enforces tenant scope + 404s on a missing/cross-tenant id.
      const entry = await loadEntry(tenantId, entryId);
      await db.transaction(async (tx) => {
        // Soft delete: tombstone the row instead of hard-deleting, so the
        // content_versions trail survives and the entry can be restored. Reads
        // filter on deleted_at IS NULL, so a tombstoned entry is invisible to
        // every normal query. This is the recovery net that makes the widened
        // agent delete permission safe.
        await tx
          .update(contentEntries)
          .set({ deletedAt: new Date(), updatedAt: new Date() })
          .where(eq(contentEntries.id, entry.id));
        const rec = recordersFor(tx);
        await rec.logs.record({
          tenantId: entry.tenantId,
          actorType: actor.actorType,
          actorId: actor.actorId,
          action: 'content.delete',
          resourceType: 'content_entry',
          resourceId: entry.id,
          result: 'success',
        });
      });
    },

    async restoreEntry(tenantId, entryId, actor) {
      // Find the tombstoned entry (loadEntry excludes deleted rows, so read it
      // directly here, scoped to the tenant).
      const [entry] = await db
        .select()
        .from(contentEntries)
        .where(
          and(
            eq(contentEntries.id, entryId),
            eq(contentEntries.tenantId, tenantId),
          ),
        )
        .limit(1);
      if (!entry) throw new NotFoundError('Content entry not found');
      if (entry.deletedAt === null) {
        throw new ConflictError('Content entry is not deleted');
      }
      const restored = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(contentEntries)
          .set({ deletedAt: null, updatedAt: new Date() })
          .where(eq(contentEntries.id, entry.id))
          .returning();
        const rec = recordersFor(tx);
        await rec.logs.record({
          tenantId: entry.tenantId,
          actorType: actor.actorType,
          actorId: actor.actorId,
          action: 'content.restore',
          resourceType: 'content_entry',
          resourceId: entry.id,
          result: 'success',
        });
        return row!;
      });
      return restored;
    },

    async listDeleted(tenantId) {
      return db
        .select()
        .from(contentEntries)
        .where(
          and(
            eq(contentEntries.tenantId, tenantId),
            isNotNull(contentEntries.deletedAt),
          ),
        )
        .orderBy(desc(contentEntries.deletedAt));
    },

    async list(tenantId, filter = {}) {
      const conditions = [
        eq(contentEntries.tenantId, tenantId),
        isNull(contentEntries.deletedAt),
      ];
      if (filter.modelId) {
        conditions.push(eq(contentEntries.modelId, filter.modelId));
      }
      if (filter.status) {
        conditions.push(eq(contentEntries.status, filter.status));
      }
      const where = and(...conditions);

      const [countRow] = await db
        .select({ count: sqlCount() })
        .from(contentEntries)
        .where(where);
      const total = Number(countRow?.count ?? 0);

      // Pagination is opt-in: when page/pageSize are given we slice, else return
      // the whole set (back-compat with callers that read every row). pageSize
      // is clamped so a caller can't ask for an unbounded or absurd page.
      let query = db
        .select()
        .from(contentEntries)
        .where(where)
        .orderBy(desc(contentEntries.updatedAt))
        .$dynamic();
      if (filter.page && filter.pageSize) {
        const pageSize = Math.min(Math.max(filter.pageSize, 1), 100);
        const page = Math.max(filter.page, 1);
        query = query.limit(pageSize).offset((page - 1) * pageSize);
      }
      const items = await query;
      return { items, total };
    },
  };
}

/** Narrow check for a Postgres unique-constraint violation (SQLSTATE 23505). */
function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  );
}

/** Extracts a string message from an unknown thrown value. */
function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
