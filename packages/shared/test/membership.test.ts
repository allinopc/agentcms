/**
 * Membership domain logic tests.
 *
 * Covers duration computation (monthly/yearly/permanent/free), single-record
 * activeness across the cancel/start/end boundaries, status derivation
 * precedence, and the member/specific-plan gate helpers — all with a pinned
 * clock so results are deterministic.
 */

import { describe, it, expect } from 'vitest';
import {
  PlanType,
  MembershipStatus,
  computeMembershipEnd,
  isPermanentPlan,
  isRecordActive,
  deriveMembershipStatus,
  hasActiveMembership,
  hasActivePlan,
  type MembershipRecord,
} from '../src/index.js';

const NOW = new Date('2026-06-15T00:00:00.000Z');
const day = (n: number) => new Date(NOW.getTime() + n * 86400000);

describe('computeMembershipEnd', () => {
  it('monthly = +30 days', () => {
    expect(computeMembershipEnd(PlanType.Monthly, NOW)).toEqual(day(30));
  });

  it('yearly = +365 days', () => {
    expect(computeMembershipEnd(PlanType.Yearly, NOW)).toEqual(day(365));
  });

  it('permanent and free have no end', () => {
    expect(computeMembershipEnd(PlanType.Permanent, NOW)).toBeNull();
    expect(computeMembershipEnd(PlanType.Free, NOW)).toBeNull();
  });
});

describe('isPermanentPlan', () => {
  it('only permanent is permanent', () => {
    expect(isPermanentPlan(PlanType.Permanent)).toBe(true);
    expect(isPermanentPlan(PlanType.Yearly)).toBe(false);
  });
});

describe('isRecordActive', () => {
  const base: MembershipRecord = {
    planType: PlanType.Monthly,
    startAt: day(-1),
    endAt: day(10),
    cancelledAt: null,
  };

  it('active inside the window', () => {
    expect(isRecordActive(base, NOW)).toBe(true);
  });

  it('inactive before start', () => {
    expect(isRecordActive({ ...base, startAt: day(1) }, NOW)).toBe(false);
  });

  it('inactive after end', () => {
    expect(isRecordActive({ ...base, endAt: day(-1) }, NOW)).toBe(false);
  });

  it('inactive when cancelled in the past', () => {
    expect(isRecordActive({ ...base, cancelledAt: day(-1) }, NOW)).toBe(false);
  });

  it('permanent (null end) is active with no upper bound', () => {
    expect(
      isRecordActive(
        {
          planType: PlanType.Permanent,
          startAt: day(-100),
          endAt: null,
          cancelledAt: null,
        },
        NOW,
      ),
    ).toBe(true);
  });
});

describe('deriveMembershipStatus', () => {
  it('none with no records', () => {
    expect(deriveMembershipStatus([], NOW)).toBe(MembershipStatus.None);
  });

  it('active for a covering fixed record', () => {
    expect(
      deriveMembershipStatus(
        [
          {
            planType: PlanType.Monthly,
            startAt: day(-1),
            endAt: day(5),
            cancelledAt: null,
          },
        ],
        NOW,
      ),
    ).toBe(MembershipStatus.Active);
  });

  it('permanent wins for an active permanent record', () => {
    expect(
      deriveMembershipStatus(
        [
          {
            planType: PlanType.Permanent,
            startAt: day(-1),
            endAt: null,
            cancelledAt: null,
          },
        ],
        NOW,
      ),
    ).toBe(MembershipStatus.Permanent);
  });

  it('expired when all fixed records are past', () => {
    expect(
      deriveMembershipStatus(
        [
          {
            planType: PlanType.Monthly,
            startAt: day(-40),
            endAt: day(-10),
            cancelledAt: null,
          },
        ],
        NOW,
      ),
    ).toBe(MembershipStatus.Expired);
  });

  it('cancelled when the only record was cancelled and none active', () => {
    expect(
      deriveMembershipStatus(
        [
          {
            planType: PlanType.Monthly,
            startAt: day(-40),
            endAt: day(20),
            cancelledAt: day(-5),
          },
        ],
        NOW,
      ),
    ).toBe(MembershipStatus.Cancelled);
  });
});

describe('hasActiveMembership / hasActivePlan', () => {
  it('member gate: true with any active record', () => {
    const records: MembershipRecord[] = [
      {
        planType: PlanType.Monthly,
        startAt: day(-1),
        endAt: day(5),
        cancelledAt: null,
      },
    ];
    expect(hasActiveMembership(records, NOW)).toBe(true);
  });

  it('member gate: false when all expired', () => {
    const records: MembershipRecord[] = [
      {
        planType: PlanType.Monthly,
        startAt: day(-40),
        endAt: day(-10),
        cancelledAt: null,
      },
    ];
    expect(hasActiveMembership(records, NOW)).toBe(false);
  });

  it('specific-plan gate: matches only the active plan id', () => {
    const records = [
      {
        planId: 'p1',
        planType: PlanType.Monthly,
        startAt: day(-1),
        endAt: day(5),
        cancelledAt: null,
      },
      {
        planId: 'p2',
        planType: PlanType.Monthly,
        startAt: day(-40),
        endAt: day(-10),
        cancelledAt: null,
      },
    ];
    expect(hasActivePlan(records, 'p1', NOW)).toBe(true);
    expect(hasActivePlan(records, 'p2', NOW)).toBe(false);
    expect(hasActivePlan(records, 'p3', NOW)).toBe(false);
  });
});
