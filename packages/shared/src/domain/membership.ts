/**
 * Membership domain logic (shared by server + admin).
 *
 * Pure, DB-free helpers for two concerns:
 *  1. Plan duration — how long a plan grants access from a start instant.
 *  2. Status derivation — given a user's membership records and "now", what is
 *     the user's effective MembershipStatus, and is any membership currently
 *     active (the gate content access checks against).
 *
 * Keeping this pure means the server computes status at read time (no stored
 * status column to drift) and tests can pin the clock deterministically.
 */

import { PlanType, MembershipStatus } from './enums.js';

/** Fixed plan durations in days. Permanent/free have no fixed window. */
export const PLAN_DURATION_DAYS: Record<string, number | null> = {
  [PlanType.Monthly]: 30,
  [PlanType.Yearly]: 365,
  [PlanType.Permanent]: null,
  [PlanType.Free]: null,
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** True when a plan type never expires (permanent). */
export function isPermanentPlan(planType: string): boolean {
  return planType === PlanType.Permanent;
}

/**
 * Computes the membership end instant for a plan starting at `startAt`.
 * Returns null for permanent plans (no expiry). Free plans are treated as a
 * fixed grant with no duration → also null (never-expiring free tier).
 */
export function computeMembershipEnd(
  planType: string,
  startAt: Date,
): Date | null {
  const days = PLAN_DURATION_DAYS[planType];
  if (days == null) return null;
  return new Date(startAt.getTime() + days * MS_PER_DAY);
}

/** A single membership record, reduced to the fields status logic needs. */
export interface MembershipRecord {
  planType: string;
  startAt: Date;
  /** null = no expiry (permanent/free). */
  endAt: Date | null;
  /** Set when the membership was cancelled early. */
  cancelledAt: Date | null;
}

/** True when this record grants access at `now`. */
export function isRecordActive(record: MembershipRecord, now: Date): boolean {
  if (record.cancelledAt && record.cancelledAt.getTime() <= now.getTime()) {
    return false;
  }
  if (record.startAt.getTime() > now.getTime()) return false;
  // null endAt = permanent/free → no upper bound.
  if (record.endAt == null) return true;
  return record.endAt.getTime() > now.getTime();
}

/**
 * Derives the effective status across all of a user's membership records.
 *
 * Precedence: any active permanent → permanent; else any active fixed → active;
 * else if a record was cancelled (and none active) → cancelled; else if any
 * record existed → expired; else none.
 */
export function deriveMembershipStatus(
  records: MembershipRecord[],
  now: Date,
): MembershipStatus {
  if (records.length === 0) return MembershipStatus.None;

  let sawCancelled = false;
  for (const r of records) {
    if (isRecordActive(r, now)) {
      return isPermanentPlan(r.planType)
        ? MembershipStatus.Permanent
        : MembershipStatus.Active;
    }
    if (r.cancelledAt) sawCancelled = true;
  }
  return sawCancelled ? MembershipStatus.Cancelled : MembershipStatus.Expired;
}

/** True when the user holds any currently-active membership (member gate). */
export function hasActiveMembership(
  records: MembershipRecord[],
  now: Date,
): boolean {
  return records.some((r) => isRecordActive(r, now));
}

/** True when the user holds a currently-active membership for `planId`. */
export function hasActivePlan(
  records: (MembershipRecord & { planId: string })[],
  planId: string,
  now: Date,
): boolean {
  return records.some((r) => r.planId === planId && isRecordActive(r, now));
}
