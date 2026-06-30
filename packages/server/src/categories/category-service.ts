/**
 * Category service — hierarchical taxonomy per site (Task 8.5).
 *
 * Categories form a tree via `parent_id` and are ordered by `sort`. `slug` is
 * unique per tenant. All operations are tenant-scoped: cross-tenant categories
 * are never visible or mutable. A parent must belong to the same tenant.
 */

import { eq, and, asc } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { categories, type Category } from '../db/schema/index.js';
import {
  ValidationError,
  ConflictError,
  NotFoundError,
} from '../errors/app-error.js';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface CreateCategoryInput {
  tenantId: string;
  name: string;
  slug: string;
  parentId?: string | null;
  sort?: number;
  enabled?: boolean;
}

export interface UpdateCategoryInput {
  name?: string;
  slug?: string;
  parentId?: string | null;
  sort?: number;
  enabled?: boolean;
}

/** Validates name/slug and throws ValidationError on bad input. */
function assertNameSlug(name: string, slug: string): void {
  const details: Record<string, string[]> = {};
  if (!name.trim()) details.name = ['required'];
  if (!slug.trim()) details.slug = ['required'];
  else if (!SLUG_RE.test(slug)) details.slug = ['invalid_format'];
  if (Object.keys(details).length > 0) {
    throw new ValidationError('Invalid category payload', details);
  }
}

function isUniqueViolation(err: unknown): boolean {
  // Drizzle wraps the driver error; the SQLSTATE may sit on the error or its
  // cause.
  const code = (err as { code?: unknown })?.code;
  const causeCode = (err as { cause?: { code?: unknown } })?.cause?.code;
  return code === '23505' || causeCode === '23505';
}

/** Throws ConflictError if a category with this slug already exists. */
async function assertSlugFree(
  db: Database,
  tenantId: string,
  slug: string,
  excludeId?: string,
): Promise<void> {
  const [existing] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.tenantId, tenantId), eq(categories.slug, slug)))
    .limit(1);
  if (existing && existing.id !== excludeId) {
    throw new ConflictError('A category with this slug already exists');
  }
}

/** Ensures a parent category exists within the same tenant. */
async function assertParent(
  db: Database,
  tenantId: string,
  parentId: string,
): Promise<void> {
  const [parent] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.id, parentId), eq(categories.tenantId, tenantId)))
    .limit(1);
  if (!parent) {
    throw new ValidationError('Parent category not found in this site', {
      parentId: ['not_found'],
    });
  }
}

export async function createCategory(
  db: Database,
  input: CreateCategoryInput,
): Promise<Category> {
  const name = input.name.trim();
  const slug = input.slug.trim();
  assertNameSlug(name, slug);
  if (input.parentId) {
    await assertParent(db, input.tenantId, input.parentId);
  }
  await assertSlugFree(db, input.tenantId, slug);
  try {
    const [row] = await db
      .insert(categories)
      .values({
        tenantId: input.tenantId,
        name,
        slug,
        parentId: input.parentId ?? null,
        sort: input.sort ?? 0,
        enabled: input.enabled ?? true,
      })
      .returning();
    return row!;
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ConflictError('A category with this slug already exists');
    }
    throw err;
  }
}

export async function listCategories(
  db: Database,
  tenantId: string,
): Promise<Category[]> {
  return db
    .select()
    .from(categories)
    .where(eq(categories.tenantId, tenantId))
    .orderBy(asc(categories.sort), asc(categories.name));
}

export async function getCategoryById(
  db: Database,
  tenantId: string,
  id: string,
): Promise<Category | undefined> {
  const [row] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.id, id), eq(categories.tenantId, tenantId)))
    .limit(1);
  return row;
}

export async function updateCategory(
  db: Database,
  tenantId: string,
  id: string,
  input: UpdateCategoryInput,
): Promise<Category> {
  const existing = await getCategoryById(db, tenantId, id);
  if (!existing) throw new NotFoundError('Category not found');

  const name = input.name !== undefined ? input.name.trim() : existing.name;
  const slug = input.slug !== undefined ? input.slug.trim() : existing.slug;
  assertNameSlug(name, slug);

  if (input.parentId) {
    if (input.parentId === id) {
      throw new ValidationError('A category cannot be its own parent', {
        parentId: ['invalid'],
      });
    }
    await assertParent(db, tenantId, input.parentId);
  }

  await assertSlugFree(db, tenantId, slug, id);
  try {
    const [row] = await db
      .update(categories)
      .set({
        name,
        slug,
        parentId:
          input.parentId !== undefined ? input.parentId : existing.parentId,
        sort: input.sort !== undefined ? input.sort : existing.sort,
        enabled: input.enabled !== undefined ? input.enabled : existing.enabled,
      })
      .where(and(eq(categories.id, id), eq(categories.tenantId, tenantId)))
      .returning();
    return row!;
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ConflictError('A category with this slug already exists');
    }
    throw err;
  }
}

export async function deleteCategory(
  db: Database,
  tenantId: string,
  id: string,
): Promise<void> {
  const [row] = await db
    .delete(categories)
    .where(and(eq(categories.id, id), eq(categories.tenantId, tenantId)))
    .returning({ id: categories.id });
  if (!row) throw new NotFoundError('Category not found');
}
