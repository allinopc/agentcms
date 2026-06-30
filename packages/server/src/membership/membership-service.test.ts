/**
 * Membership service tests (against the test database).
 *
 * Covers plan CRUD (tenant-scoped slug uniqueness, type validation, update),
 * grant validity computation (monthly window, permanent no-expiry), expired vs
 * active status derivation with a pinned clock, specific-plan matching, cancel,
 * and tenant isolation of grants.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { PlanType, MembershipStatus } from '@agentcms/shared';
import { createTestDbClient, truncateAll } from '../db/test-utils/index.js';
import type { DbClient } from '../db/client.js';
import {
  createMembershipPlan,
  listMembershipPlans,
  getMembershipPlanById,
  updateMembershipPlan,
} from './membership-plan-service.js';
import { createMembershipService } from './membership-service.js';
import { tenants, frontendUsers } from '../db/schema/index.js';
import { hashPassword } from '../auth/password.js';

let client: DbClient;
let siteA: string;
let siteB: string;
let userA: string;

beforeAll(() => {
  client = createTestDbClient();
});

afterAll(async () => {
  await client.close();
});

async function makeUser(tenantId: string, email: string): Promise<string> {
  const [row] = await client.db
    .insert(frontendUsers)
    .values({
      tenantId,
      email,
      passwordHash: await hashPassword('supersecret'),
      status: 'active',
    })
    .returning({ id: frontendUsers.id });
  return row!.id;
}

beforeEach(async () => {
  await truncateAll(client);
  const rows = await client.db
    .insert(tenants)
    .values([
      { name: 'A', slug: 'site-a' },
      { name: 'B', slug: 'site-b' },
    ])
    .returning({ id: tenants.id });
  siteA = rows[0]!.id;
  siteB = rows[1]!.id;
  userA = await makeUser(siteA, 'a@example.com');
});

describe('membership plan service', () => {
  it('creates a plan and enforces per-tenant slug uniqueness', async () => {
    const plan = await createMembershipPlan(client.db, {
      tenantId: siteA,
      name: 'Gold',
      slug: 'gold',
      type: PlanType.Monthly,
      priceCents: 999,
    });
    expect(plan.type).toBe(PlanType.Monthly);
    expect(plan.priceCents).toBe(999);

    await expect(
      createMembershipPlan(client.db, {
        tenantId: siteA,
        name: 'Gold 2',
        slug: 'gold',
        type: PlanType.Yearly,
      }),
    ).rejects.toThrow(/already exists/);

    // Same slug on a different site is fine.
    const onB = await createMembershipPlan(client.db, {
      tenantId: siteB,
      name: 'Gold',
      slug: 'gold',
      type: PlanType.Yearly,
    });
    expect(onB.id).not.toBe(plan.id);
  });

  it('rejects an invalid type and negative price', async () => {
    await expect(
      createMembershipPlan(client.db, {
        tenantId: siteA,
        name: 'X',
        slug: 'x',
        type: 'weekly',
      }),
    ).rejects.toThrow(/Invalid/);
    await expect(
      createMembershipPlan(client.db, {
        tenantId: siteA,
        name: 'X',
        slug: 'x2',
        type: PlanType.Monthly,
        priceCents: -1,
      }),
    ).rejects.toThrow(/Invalid/);
  });

  it('updates mutable fields and stays tenant-scoped', async () => {
    const plan = await createMembershipPlan(client.db, {
      tenantId: siteA,
      name: 'Gold',
      slug: 'gold',
      type: PlanType.Monthly,
    });
    const updated = await updateMembershipPlan(client.db, siteA, plan.id, {
      name: 'Gold Plus',
      enabled: false,
    });
    expect(updated?.name).toBe('Gold Plus');
    expect(updated?.enabled).toBe(false);

    // Cross-tenant update returns undefined (no leak).
    const cross = await updateMembershipPlan(client.db, siteB, plan.id, {
      name: 'Hack',
    });
    expect(cross).toBeUndefined();

    const list = await listMembershipPlans(client.db, siteA);
    expect(list).toHaveLength(1);
    expect(
      await getMembershipPlanById(client.db, siteB, plan.id),
    ).toBeUndefined();
  });
});

describe('membership service: grant + status', () => {
  const NOW = new Date('2026-06-15T00:00:00.000Z');
  const svc = () => createMembershipService({ db: client.db, now: () => NOW });

  it('grants a monthly membership with a +30d end and active status', async () => {
    const plan = await createMembershipPlan(client.db, {
      tenantId: siteA,
      name: 'Monthly',
      slug: 'monthly',
      type: PlanType.Monthly,
    });
    const m = await svc().grant({
      tenantId: siteA,
      userId: userA,
      planId: plan.id,
    });
    expect(m.endAt).toEqual(new Date(NOW.getTime() + 30 * 86400000));
    expect(await svc().resolveStatus(siteA, userA)).toBe(
      MembershipStatus.Active,
    );
    expect(await svc().isActiveMember(siteA, userA)).toBe(true);
  });

  it('grants a permanent membership with no expiry', async () => {
    const plan = await createMembershipPlan(client.db, {
      tenantId: siteA,
      name: 'Lifetime',
      slug: 'lifetime',
      type: PlanType.Permanent,
    });
    const m = await svc().grant({
      tenantId: siteA,
      userId: userA,
      planId: plan.id,
    });
    expect(m.endAt).toBeNull();
    expect(await svc().resolveStatus(siteA, userA)).toBe(
      MembershipStatus.Permanent,
    );
  });

  it('derives expired once the window passes', async () => {
    const plan = await createMembershipPlan(client.db, {
      tenantId: siteA,
      name: 'Monthly',
      slug: 'monthly',
      type: PlanType.Monthly,
    });
    // Grant in the past so it is already expired at NOW.
    const past = createMembershipService({
      db: client.db,
      now: () => new Date(NOW.getTime() - 60 * 86400000),
    });
    await past.grant({ tenantId: siteA, userId: userA, planId: plan.id });
    expect(await svc().resolveStatus(siteA, userA)).toBe(
      MembershipStatus.Expired,
    );
    expect(await svc().isActiveMember(siteA, userA)).toBe(false);
  });

  it('matches a specific plan only when active', async () => {
    const gold = await createMembershipPlan(client.db, {
      tenantId: siteA,
      name: 'Gold',
      slug: 'gold',
      type: PlanType.Monthly,
    });
    const silver = await createMembershipPlan(client.db, {
      tenantId: siteA,
      name: 'Silver',
      slug: 'silver',
      type: PlanType.Monthly,
    });
    await svc().grant({ tenantId: siteA, userId: userA, planId: gold.id });
    expect(await svc().hasPlan(siteA, userA, gold.id)).toBe(true);
    expect(await svc().hasPlan(siteA, userA, silver.id)).toBe(false);
  });

  it('cancel revokes active access', async () => {
    const plan = await createMembershipPlan(client.db, {
      tenantId: siteA,
      name: 'Monthly',
      slug: 'monthly',
      type: PlanType.Monthly,
    });
    const m = await svc().grant({
      tenantId: siteA,
      userId: userA,
      planId: plan.id,
    });
    await svc().cancel({ tenantId: siteA, userId: userA, membershipId: m.id });
    expect(await svc().isActiveMember(siteA, userA)).toBe(false);
    expect(await svc().resolveStatus(siteA, userA)).toBe(
      MembershipStatus.Cancelled,
    );
  });

  it('rejects granting a plan from another tenant', async () => {
    const planB = await createMembershipPlan(client.db, {
      tenantId: siteB,
      name: 'B Gold',
      slug: 'gold',
      type: PlanType.Monthly,
    });
    await expect(
      svc().grant({ tenantId: siteA, userId: userA, planId: planB.id }),
    ).rejects.toThrow(/not found/);
  });

  it('rejects granting a disabled plan', async () => {
    const plan = await createMembershipPlan(client.db, {
      tenantId: siteA,
      name: 'Off',
      slug: 'off',
      type: PlanType.Monthly,
      enabled: false,
    });
    await expect(
      svc().grant({ tenantId: siteA, userId: userA, planId: plan.id }),
    ).rejects.toThrow(/disabled/);
  });
});
