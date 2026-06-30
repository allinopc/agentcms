/**
 * Content model service layer.
 *
 * Creates, lists, and fetches content models scoped to a tenant (site). Field
 * definitions are validated against the 9 phase-1 field types via the shared
 * `validateFieldDefinitions`; relation targets are additionally checked to
 * exist within the same tenant (a cross-tenant or missing target is rejected).
 *
 * Slug is unique per tenant: the same slug may exist on different sites.
 */

import { eq, and, asc, inArray, count, isNull } from 'drizzle-orm';
import {
  validateFieldDefinitions,
  ContentFieldType,
  type ContentFieldDefinition,
} from '@agentcms/shared';
import type { Database } from '../db/client.js';
import {
  contentModels,
  contentEntries,
  type ContentModel,
} from '../db/schema/index.js';
import { ConflictError, ValidationError } from '../errors/app-error.js';

/** Slug must be URL-safe: lowercase alnum + hyphens. */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface CreateContentModelInput {
  tenantId: string;
  name: string;
  slug: string;
  fields: ContentFieldDefinition[];
  enabled?: boolean;
}

export interface ListContentModelsFilter {
  /** Optional enabled-state filter. */
  enabled?: boolean;
}

/**
 * Creates a content model after validating its field definitions and ensuring
 * tenant-scoped slug uniqueness.
 */
export async function createContentModel(
  db: Database,
  input: CreateContentModelInput,
): Promise<ContentModel> {
  const name = input.name?.trim() ?? '';
  const slug = input.slug?.trim() ?? '';
  const details: Record<string, string[]> = {};
  if (!name) details.name = ['required'];
  if (!slug) details.slug = ['required'];
  else if (!SLUG_RE.test(slug)) details.slug = ['invalid_format'];

  const fieldResult = validateFieldDefinitions(input.fields);
  if (!fieldResult.ok) {
    details.fields = fieldResult.errors.map((e) => e.message);
  }

  if (Object.keys(details).length > 0) {
    throw new ValidationError('Invalid content model payload', details);
  }

  // Relation targets must exist within the same tenant.
  await assertRelationTargetsExist(db, input.tenantId, input.fields);

  // Tenant-scoped slug uniqueness (pre-check + DB constraint safety net).
  const existing = await db
    .select({ id: contentModels.id })
    .from(contentModels)
    .where(
      and(
        eq(contentModels.tenantId, input.tenantId),
        eq(contentModels.slug, slug),
      ),
    )
    .limit(1);
  if (existing.length > 0) {
    throw new ConflictError(
      `Content model slug "${slug}" already exists for this site`,
    );
  }

  try {
    const [row] = await db
      .insert(contentModels)
      .values({
        tenantId: input.tenantId,
        name,
        slug,
        fields: input.fields,
        enabled: input.enabled ?? true,
      })
      .returning();
    return row!;
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ConflictError(
        `Content model slug "${slug}" already exists for this site`,
      );
    }
    throw err;
  }
}

/** Lists content models for a tenant, optionally filtered by enabled state. */
export async function listContentModels(
  db: Database,
  tenantId: string,
  filter: ListContentModelsFilter = {},
): Promise<ContentModel[]> {
  const conditions = [eq(contentModels.tenantId, tenantId)];
  if (filter.enabled !== undefined) {
    conditions.push(eq(contentModels.enabled, filter.enabled));
  }
  return db
    .select()
    .from(contentModels)
    .where(and(...conditions))
    .orderBy(asc(contentModels.name));
}

/**
 * Fetches a content model by id, scoped to a tenant. Returns undefined when the
 * model does not exist OR belongs to another tenant (callers map to 404 — never
 * reveal cross-tenant existence).
 */
export async function getContentModelById(
  db: Database,
  tenantId: string,
  id: string,
): Promise<ContentModel | undefined> {
  const [row] = await db
    .select()
    .from(contentModels)
    .where(and(eq(contentModels.id, id), eq(contentModels.tenantId, tenantId)))
    .limit(1);
  return row;
}

export interface UpdateContentModelInput {
  name?: string;
  slug?: string;
  fields?: ContentFieldDefinition[];
  enabled?: boolean;
}

/**
 * Updates a content model (partial). Only provided fields change. Validates
 * slug format + tenant-scoped uniqueness and field definitions when supplied.
 * Returns undefined when the model is missing or belongs to another tenant.
 */
export async function updateContentModel(
  db: Database,
  tenantId: string,
  id: string,
  input: UpdateContentModelInput,
): Promise<ContentModel | undefined> {
  const existing = await getContentModelById(db, tenantId, id);
  if (!existing) return undefined;

  const patch: Partial<typeof contentModels.$inferInsert> = {};
  const details: Record<string, string[]> = {};

  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) details.name = ['required'];
    else patch.name = name;
  }

  let nextSlug: string | undefined;
  if (input.slug !== undefined) {
    nextSlug = input.slug.trim();
    if (!nextSlug) details.slug = ['required'];
    else if (!SLUG_RE.test(nextSlug)) details.slug = ['invalid_format'];
    else patch.slug = nextSlug;
  }

  if (input.fields !== undefined) {
    const fieldResult = validateFieldDefinitions(input.fields);
    if (!fieldResult.ok) details.fields = fieldResult.errors.map((e) => e.message);
    else patch.fields = input.fields;
  }

  if (input.enabled !== undefined) patch.enabled = input.enabled;

  if (Object.keys(details).length > 0) {
    throw new ValidationError('Invalid content model payload', details);
  }

  if (input.fields !== undefined) {
    await assertRelationTargetsExist(db, tenantId, input.fields);
  }

  // Tenant-scoped slug uniqueness when slug changes.
  if (nextSlug && nextSlug !== existing.slug) {
    const clash = await db
      .select({ id: contentModels.id })
      .from(contentModels)
      .where(
        and(
          eq(contentModels.tenantId, tenantId),
          eq(contentModels.slug, nextSlug),
        ),
      )
      .limit(1);
    if (clash.length > 0) {
      throw new ConflictError(
        `Content model slug "${nextSlug}" already exists for this site`,
      );
    }
  }

  if (Object.keys(patch).length === 0) return existing;

  try {
    const [row] = await db
      .update(contentModels)
      .set({ ...patch, updatedAt: new Date() })
      .where(
        and(eq(contentModels.id, id), eq(contentModels.tenantId, tenantId)),
      )
      .returning();
    return row;
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ConflictError(
        `Content model slug "${nextSlug}" already exists for this site`,
      );
    }
    throw err;
  }
}

/**
 * Deletes a content model. Refuses (ConflictError) when entries still reference
 * it — the entry FK is ON DELETE CASCADE, so deleting would silently wipe all
 * content. Beginners must clear entries first. Returns false when not found.
 */
export async function deleteContentModel(
  db: Database,
  tenantId: string,
  id: string,
): Promise<boolean> {
  const existing = await getContentModelById(db, tenantId, id);
  if (!existing) return false;

  const [entryRow] = await db
    .select({ value: count() })
    .from(contentEntries)
    .where(
      and(
        eq(contentEntries.modelId, id),
        isNull(contentEntries.deletedAt),
      ),
    );
  const entryCount = entryRow?.value ?? 0;
  if (entryCount > 0) {
    throw new ConflictError(
      `Cannot delete: ${entryCount} content item(s) still use this model. Delete them first.`,
    );
  }

  await db
    .delete(contentModels)
    .where(and(eq(contentModels.id, id), eq(contentModels.tenantId, tenantId)));
  return true;
}

/** Verifies every relation field's target model exists in the same tenant. */
async function assertRelationTargetsExist(
  db: Database,
  tenantId: string,
  fields: ContentFieldDefinition[],
): Promise<void> {
  const targetIds = fields
    .filter((f) => f.type === ContentFieldType.Relation && f.targetModelId)
    .map((f) => f.targetModelId as string);
  if (targetIds.length === 0) return;

  const unique = [...new Set(targetIds)];
  const found = await db
    .select({ id: contentModels.id })
    .from(contentModels)
    .where(
      and(
        eq(contentModels.tenantId, tenantId),
        inArray(contentModels.id, unique),
      ),
    );
  const foundIds = new Set(found.map((r) => r.id));
  const missing = unique.filter((id) => !foundIds.has(id));
  if (missing.length > 0) {
    throw new ValidationError('Invalid content model payload', {
      fields: missing.map(
        (id) => `relation target model "${id}" not found in this site`,
      ),
    });
  }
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
