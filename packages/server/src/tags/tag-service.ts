/**
 * Tag service — flat labels per site (Task 8.5).
 *
 * `slug` is unique per tenant. All operations are tenant-scoped; cross-tenant
 * tags are never visible or mutable.
 */

import { eq, and, asc } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { tags, type Tag } from '../db/schema/index.js';
import {
  ValidationError,
  ConflictError,
  NotFoundError,
} from '../errors/app-error.js';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface CreateTagInput {
  tenantId: string;
  name: string;
  slug: string;
}

function isUniqueViolation(err: unknown): boolean {
  const code = (err as { code?: unknown })?.code;
  const causeCode = (err as { cause?: { code?: unknown } })?.cause?.code;
  return code === '23505' || causeCode === '23505';
}

export async function createTag(
  db: Database,
  input: CreateTagInput,
): Promise<Tag> {
  const name = input.name.trim();
  const slug = input.slug.trim();
  const details: Record<string, string[]> = {};
  if (!name) details.name = ['required'];
  if (!slug) details.slug = ['required'];
  else if (!SLUG_RE.test(slug)) details.slug = ['invalid_format'];
  if (Object.keys(details).length > 0) {
    throw new ValidationError('Invalid tag payload', details);
  }

  const [existing] = await db
    .select({ id: tags.id })
    .from(tags)
    .where(and(eq(tags.tenantId, input.tenantId), eq(tags.slug, slug)))
    .limit(1);
  if (existing) {
    throw new ConflictError('A tag with this slug already exists');
  }

  try {
    const [row] = await db
      .insert(tags)
      .values({ tenantId: input.tenantId, name, slug })
      .returning();
    return row!;
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ConflictError('A tag with this slug already exists');
    }
    throw err;
  }
}

export async function listTags(db: Database, tenantId: string): Promise<Tag[]> {
  return db
    .select()
    .from(tags)
    .where(eq(tags.tenantId, tenantId))
    .orderBy(asc(tags.name));
}

export async function getTagById(
  db: Database,
  tenantId: string,
  id: string,
): Promise<Tag | undefined> {
  const [row] = await db
    .select()
    .from(tags)
    .where(and(eq(tags.id, id), eq(tags.tenantId, tenantId)))
    .limit(1);
  return row;
}

export async function deleteTag(
  db: Database,
  tenantId: string,
  id: string,
): Promise<void> {
  const [row] = await db
    .delete(tags)
    .where(and(eq(tags.id, id), eq(tags.tenantId, tenantId)))
    .returning({ id: tags.id });
  if (!row) throw new NotFoundError('Tag not found');
}
