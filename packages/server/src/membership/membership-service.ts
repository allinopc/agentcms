/**
 * Membership service (Phase 3).
 *
 * Grants, cancels, and reads site-user memberships. Effective status is derived
 * from records + an injectable clock via the shared membership domain logic, so
 * nothing is stored that can drift out of sync with wall-clock time.
 *
 * Phase 3 grants come from an admin (manage_membership). Phase 4 payment success
 * will call `grant` on the same path. All operations are tenant-scoped.
 */

import { eq, and, desc, isNull } from 'drizzle-orm';
import {
  computeMembershipEnd,
  deriveMembershipStatus,
  hasActiveMembership,
  hasActivePlan,
  type MembershipStatus,
  type MembershipRecord,
} from '@agentcms/shared';
import type { Database, DbExecutor } from '../db/client.js';
import {
  memberships,
  membershipPlans,
  type Membership,
} from '../db/schema/index.js';
import { NotFoundError, ValidationError } from '../errors/app-error.js';

export interface MembershipService {
  /** Grants `userId` a membership to `planId`, computing the end from the plan type. */
  grant(input: {
    tenantId: string;
    userId: string;
    planId: string;
    /** Executor to enlist in a caller's transaction (e.g. payment success). */
    tx?: DbExecutor;
  }): Promise<Membership>;
  /**
   * Cancels a membership (sets cancelledAt = now). Tenant- and user-scoped: the
   * membership must belong to `userId`, so a membership id from another user
   * can't be cancelled via a mismatched URL. Idempotent — re-cancelling an
   * already-cancelled membership preserves the original cancelledAt.
   */
  cancel(input: {
    tenantId: string;
    userId: string;
    membershipId: string;
  }): Promise<Membership>;
  /** Lists a user's membership records (newest first), tenant-scoped. */
  listForUser(tenantId: string, userId: string): Promise<Membership[]>;
  /** Derives the user's effective status at "now". */
  resolveStatus(tenantId: string, userId: string): Promise<MembershipStatus>;
  /** True when the user holds any currently-active membership. */
  isActiveMember(tenantId: string, userId: string): Promise<boolean>;
  /** True when the user holds a currently-active membership for `planId`. */
  hasPlan(tenantId: string, userId: string, planId: string): Promise<boolean>;
  /**
   * Resolves the viewer's membership snapshot in a SINGLE query: whether they
   * hold any active membership and the distinct set of active plan ids. Use
   * this instead of listForUser + per-record hasPlan (which re-runs the join
   * once per record — an N+1 on every gated content read).
   */
  resolveActivePlans(
    tenantId: string,
    userId: string,
  ): Promise<{ isActiveMember: boolean; activePlanIds: string[] }>;
}

export interface CreateMembershipServiceOptions {
  db: Database;
  /** Injectable clock (Date) for deterministic tests. */
  now?: () => Date;
}

/** Maps a DB row to the pure domain record shape (with planType + planId). */
function toRecord(
  row: Membership,
  planType: string,
): MembershipRecord & { planId: string } {
  return {
    planId: row.planId,
    planType,
    startAt: row.startAt,
    endAt: row.endAt,
    cancelledAt: row.cancelledAt,
  };
}

export function createMembershipService(
  options: CreateMembershipServiceOptions,
): MembershipService {
  const { db } = options;
  const now = options.now ?? (() => new Date());

  /** Loads a user's records joined with their plan type. */
  async function loadRecords(
    tenantId: string,
    userId: string,
  ): Promise<(MembershipRecord & { planId: string })[]> {
    const rows = await db
      .select({
        membership: memberships,
        planType: membershipPlans.type,
      })
      .from(memberships)
      .innerJoin(membershipPlans, eq(memberships.planId, membershipPlans.id))
      .where(
        and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)),
      );
    return rows.map((r) => toRecord(r.membership, r.planType));
  }

  return {
    async grant({ tenantId, userId, planId, tx }) {
      const exec: DbExecutor = tx ?? db;
      // Plan must exist within the same tenant.
      const [plan] = await exec
        .select()
        .from(membershipPlans)
        .where(
          and(
            eq(membershipPlans.id, planId),
            eq(membershipPlans.tenantId, tenantId),
          ),
        )
        .limit(1);
      if (!plan) throw new NotFoundError('Membership plan not found');
      if (!plan.enabled) {
        throw new ValidationError('Cannot grant a disabled plan', {
          planId: ['disabled'],
        });
      }

      const startAt = now();
      const endAt = computeMembershipEnd(plan.type, startAt);
      const [row] = await exec
        .insert(memberships)
        .values({ tenantId, userId, planId, startAt, endAt })
        .returning();
      return row!;
    },

    async cancel({ tenantId, userId, membershipId }) {
      // Idempotent + user-scoped: only flip cancelledAt when still null, and
      // require the membership to belong to this user in this tenant. A
      // re-cancel (cancelledAt already set) matches no row for the update, so we
      // fall back to reading the existing row and return it unchanged rather
      // than overwriting the original cancellation timestamp.
      const [updated] = await db
        .update(memberships)
        .set({ cancelledAt: now(), updatedAt: now() })
        .where(
          and(
            eq(memberships.id, membershipId),
            eq(memberships.tenantId, tenantId),
            eq(memberships.userId, userId),
            isNull(memberships.cancelledAt),
          ),
        )
        .returning();
      if (updated) return updated;

      // No row updated: either it doesn't exist for this user, or it was
      // already cancelled. Distinguish the two so a mismatched id still 404s.
      const [existing] = await db
        .select()
        .from(memberships)
        .where(
          and(
            eq(memberships.id, membershipId),
            eq(memberships.tenantId, tenantId),
            eq(memberships.userId, userId),
          ),
        )
        .limit(1);
      if (!existing) throw new NotFoundError('Membership not found');
      return existing;
    },

    async listForUser(tenantId, userId) {
      return db
        .select()
        .from(memberships)
        .where(
          and(
            eq(memberships.tenantId, tenantId),
            eq(memberships.userId, userId),
          ),
        )
        .orderBy(desc(memberships.createdAt));
    },

    async resolveStatus(tenantId, userId) {
      const records = await loadRecords(tenantId, userId);
      return deriveMembershipStatus(records, now());
    },

    async isActiveMember(tenantId, userId) {
      const records = await loadRecords(tenantId, userId);
      return hasActiveMembership(records, now());
    },

    async hasPlan(tenantId, userId, planId) {
      const records = await loadRecords(tenantId, userId);
      return hasActivePlan(records, planId, now());
    },

    async resolveActivePlans(tenantId, userId) {
      const at = now();
      const records = await loadRecords(tenantId, userId);
      const activePlanIds: string[] = [];
      for (const r of records) {
        // hasActivePlan is a pure predicate over the already-loaded records, so
        // this stays a single DB round-trip regardless of record count.
        if (
          hasActivePlan(records, r.planId, at) &&
          !activePlanIds.includes(r.planId)
        ) {
          activePlanIds.push(r.planId);
        }
      }
      return {
        isActiveMember: hasActiveMembership(records, at),
        activePlanIds,
      };
    },
  };
}
