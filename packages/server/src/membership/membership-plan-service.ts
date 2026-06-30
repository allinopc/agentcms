/**
 * Membership plan service (Phase 3).
 *
 * Tenant-scoped CRUD for membership plans. Plan `type` is validated against the
 * shared PlanType set; slug is URL-safe and unique per tenant. Mirrors the
 * content-model service conventions (pre-check + 23505 safety net, 404-on-
 * cross-tenant via tenant-scoped reads).
 */

import { eq, and, asc } from 'drizzle-orm';
import { PlanType } from '@agentcms/shared';
import type { Database } from '../db/client.js';
import { membershipPlans, type MembershipPlan } from '../db/schema/index.js';
import { ConflictError, ValidationError } from '../errors/app-error.js';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VALID_TYPES = new Set<string>(Object.values(PlanType));

export interface CreatePlanInput {
  tenantId: string;
  name: string;
  slug: string;
  type: string;
  priceCents?: number;
  description?: string | null;
  benefits?: string | null;
  enabled?: boolean;
}

export interface UpdatePlanInput {
  name?: string;
  priceCents?: number;
  description?: string | null;
  benefits?: string | null;
  enabled?: boolean;
}

function validateCore(
  name: string,
  slug: string,
  type: string,
  priceCents: number,
): void {
  const details: Record<string, string[]> = {};
  if (!name) details.name = ['required'];
  if (!slug) details.slug = ['required'];
  else if (!SLUG_RE.test(slug)) details.slug = ['invalid_format'];
  if (!VALID_TYPES.has(type)) details.type = ['invalid'];
  if (!Number.isInteger(priceCents) || priceCents < 0) {
    details.priceCents = ['invalid'];
  }
  if (Object.keys(details).length > 0) {
    throw new ValidationError('Invalid membership plan payload', details);
  }
}

export async function createMembershipPlan(
  db: Database,
  input: CreatePlanInput,
): Promise<MembershipPlan> {
  const name = input.name?.trim() ?? '';
  const slug = input.slug?.trim() ?? '';
  const priceCents = input.priceCents ?? 0;
  validateCore(name, slug, input.type, priceCents);

  const existing = await db
    .select({ id: membershipPlans.id })
    .from(membershipPlans)
    .where(
      and(
        eq(membershipPlans.tenantId, input.tenantId),
        eq(membershipPlans.slug, slug),
      ),
    )
    .limit(1);
  if (existing.length > 0) {
    throw new ConflictError(
      `Membership plan slug "${slug}" already exists for this site`,
    );
  }

  try {
    const [row] = await db
      .insert(membershipPlans)
      .values({
        tenantId: input.tenantId,
        name,
        slug,
        type: input.type,
        priceCents,
        description: input.description ?? null,
        benefits: input.benefits ?? null,
        enabled: input.enabled ?? true,
      })
      .returning();
    return row!;
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ConflictError(
        `Membership plan slug "${slug}" already exists for this site`,
      );
    }
    throw err;
  }
}

export async function listMembershipPlans(
  db: Database,
  tenantId: string,
): Promise<MembershipPlan[]> {
  return db
    .select()
    .from(membershipPlans)
    .where(eq(membershipPlans.tenantId, tenantId))
    .orderBy(asc(membershipPlans.name));
}

/** Fetches a plan scoped to a tenant (undefined when missing or cross-tenant). */
export async function getMembershipPlanById(
  db: Database,
  tenantId: string,
  id: string,
): Promise<MembershipPlan | undefined> {
  const [row] = await db
    .select()
    .from(membershipPlans)
    .where(
      and(eq(membershipPlans.id, id), eq(membershipPlans.tenantId, tenantId)),
    )
    .limit(1);
  return row;
}

/**
 * Updates mutable plan fields (not type/slug — changing duration semantics on an
 * existing plan would retroactively alter granted memberships). Tenant-scoped;
 * returns undefined when the plan is missing or belongs to another tenant.
 */
export async function updateMembershipPlan(
  db: Database,
  tenantId: string,
  id: string,
  input: UpdatePlanInput,
): Promise<MembershipPlan | undefined> {
  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) {
      throw new ValidationError('Invalid membership plan payload', {
        name: ['required'],
      });
    }
    patch.name = name;
  }
  if (input.priceCents !== undefined) {
    if (!Number.isInteger(input.priceCents) || input.priceCents < 0) {
      throw new ValidationError('Invalid membership plan payload', {
        priceCents: ['invalid'],
      });
    }
    patch.priceCents = input.priceCents;
  }
  if (input.description !== undefined) patch.description = input.description;
  if (input.benefits !== undefined) patch.benefits = input.benefits;
  if (input.enabled !== undefined) patch.enabled = input.enabled;

  if (Object.keys(patch).length === 0) {
    return getMembershipPlanById(db, tenantId, id);
  }
  patch.updatedAt = new Date();

  const [row] = await db
    .update(membershipPlans)
    .set(patch)
    .where(
      and(eq(membershipPlans.id, id), eq(membershipPlans.tenantId, tenantId)),
    )
    .returning();
  return row;
}

/**
 * Deletes a membership plan (tenant-scoped). Memberships reference the plan with
 * an onDelete: 'restrict' FK, so Postgres rejects (23503) the delete while any
 * membership still points at it — we surface that as a clear ConflictError
 * telling the admin to disable the plan instead. Returns false if no such plan.
 */
export async function deleteMembershipPlan(
  db: Database,
  tenantId: string,
  id: string,
): Promise<boolean> {
  try {
    const rows = await db
      .delete(membershipPlans)
      .where(
        and(eq(membershipPlans.id, id), eq(membershipPlans.tenantId, tenantId)),
      )
      .returning({ id: membershipPlans.id });
    return rows.length > 0;
  } catch (err) {
    if (isForeignKeyViolation(err)) {
      throw new ConflictError(
        'Plan is in use by existing memberships; disable it instead of deleting',
      );
    }
    throw err;
  }
}

function isForeignKeyViolation(err: unknown): boolean {
  const code = (err as { code?: unknown })?.code;
  const causeCode = (err as { cause?: { code?: unknown } })?.cause?.code;
  return code === '23503' || causeCode === '23503';
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  );
}
