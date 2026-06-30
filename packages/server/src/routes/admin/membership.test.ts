/**
 * Admin membership management integration tests (Phase 3).
 *
 * Covers:
 *  - membership-plan CRUD (create/list/get/update) scoped to the active site;
 *  - the manage_membership permission gate (an Author is forbidden);
 *  - granting + cancelling a user's membership, with operation logging;
 *  - the user detail endpoint embedding membership records + derived status;
 *  - tenant isolation (a plan id from another site resolves 404).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq, and } from 'drizzle-orm';
import { AdminRole, PlanType, MembershipStatus } from '@agentcms/shared';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';
import { hashPassword } from '../../auth/password.js';
import { createMembershipPlan } from '../../membership/membership-plan-service.js';
import {
  tenants,
  adminUsers,
  adminUserRoles,
  adminUserSites,
  roles,
  operationLogs,
} from '../../db/schema/index.js';

let h: TestHarness;
let tenantId: string;
let otherTenantId: string;
let userId: string;

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

async function createAdminWithRole(email: string, roleKey: string) {
  const [role] = await h.client.db
    .select({ id: roles.id })
    .from(roles)
    .where(eq(roles.key, roleKey))
    .limit(1);
  const [user] = await h.client.db
    .insert(adminUsers)
    .values({
      tenantId,
      email,
      passwordHash: await hashPassword('passw0rd123'),
      displayName: email,
    })
    .returning({ id: adminUsers.id });
  await h.client.db
    .insert(adminUserRoles)
    .values({ adminUserId: user!.id, roleId: role!.id });
  await h.client.db
    .insert(adminUserSites)
    .values({ adminUserId: user!.id, tenantId });
}

async function login(email: string, password: string): Promise<string> {
  const res = await h.app.request('/api/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return (await res.json()).data.accessToken;
}

function headers(token: string, tenant = tenantId) {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${token}`,
    'x-tenant-id': tenant,
  };
}

beforeEach(async () => {
  await truncateAll(h.client);
  const seeded = await seedDatabase(h.client.db);
  tenantId = seeded.tenantId;
  userId = seeded.frontendUserIds.active;
  const [other] = await h.client.db
    .insert(tenants)
    .values({ name: 'Other Site', slug: 'other-site-mp' })
    .returning({ id: tenants.id });
  otherTenantId = other!.id;
  await createAdminWithRole('mp-admin@test.local', AdminRole.SuperAdmin);
  await createAdminWithRole('mp-author@test.local', AdminRole.Author);
});

describe('membership plan CRUD', () => {
  it('creates, lists, fetches, and updates a plan', async () => {
    const token = await login('mp-admin@test.local', 'passw0rd123');

    const created = await h.app.request('/api/admin/membership-plans', {
      method: 'POST',
      headers: headers(token),
      body: JSON.stringify({
        name: 'Gold',
        slug: 'gold',
        type: PlanType.Monthly,
        priceCents: 1999,
        benefits: 'All access',
      }),
    });
    expect(created.status).toBe(201);
    const plan = (await created.json()).data;
    expect(plan.priceCents).toBe(1999);

    const list = await h.app.request('/api/admin/membership-plans', {
      headers: headers(token),
    });
    expect((await list.json()).data.items).toHaveLength(1);

    const updated = await h.app.request(
      `/api/admin/membership-plans/${plan.id}`,
      {
        method: 'PATCH',
        headers: headers(token),
        body: JSON.stringify({ priceCents: 2999, enabled: false }),
      },
    );
    const updatedPlan = (await updated.json()).data;
    expect(updatedPlan.priceCents).toBe(2999);
    expect(updatedPlan.enabled).toBe(false);
  });

  it('forbids an Author (no manage_membership)', async () => {
    const token = await login('mp-author@test.local', 'passw0rd123');
    const res = await h.app.request('/api/admin/membership-plans', {
      method: 'POST',
      headers: headers(token),
      body: JSON.stringify({ name: 'X', slug: 'x', type: PlanType.Monthly }),
    });
    expect(res.status).toBe(403);
  });

  it('404s a plan id from another site (tenant isolation)', async () => {
    const token = await login('mp-admin@test.local', 'passw0rd123');
    const foreign = await createMembershipPlan(h.client.db, {
      tenantId: otherTenantId,
      name: 'Foreign',
      slug: 'foreign',
      type: PlanType.Yearly,
    });
    const res = await h.app.request(
      `/api/admin/membership-plans/${foreign.id}`,
      { headers: headers(token) },
    );
    expect(res.status).toBe(404);
  });
});

describe('grant + cancel membership', () => {
  it('grants a plan, reflects it in user detail, then cancels', async () => {
    const token = await login('mp-admin@test.local', 'passw0rd123');
    const plan = await createMembershipPlan(h.client.db, {
      tenantId,
      name: 'Monthly',
      slug: 'monthly',
      type: PlanType.Monthly,
    });

    const granted = await h.app.request(
      `/api/admin/users/${userId}/memberships`,
      {
        method: 'POST',
        headers: headers(token),
        body: JSON.stringify({ planId: plan.id }),
      },
    );
    expect(granted.status).toBe(200);
    const membership = (await granted.json()).data;

    // User detail shows the membership + an active derived status.
    const detail = await h.app.request(`/api/admin/users/${userId}`, {
      headers: headers(token),
    });
    const detailBody = (await detail.json()).data;
    expect(detailBody.membershipStatus).toBe(MembershipStatus.Active);
    expect(detailBody.memberships).toHaveLength(1);

    // Operation log recorded the grant.
    const logs = await h.client.db
      .select()
      .from(operationLogs)
      .where(
        and(
          eq(operationLogs.tenantId, tenantId),
          eq(operationLogs.action, 'membership.grant'),
        ),
      );
    expect(logs).toHaveLength(1);

    // Cancel revokes it.
    const cancelled = await h.app.request(
      `/api/admin/users/${userId}/memberships/${membership.id}/cancel`,
      { method: 'POST', headers: headers(token) },
    );
    expect(cancelled.status).toBe(200);

    const after = await h.app.request(`/api/admin/users/${userId}`, {
      headers: headers(token),
    });
    expect((await after.json()).data.membershipStatus).toBe(
      MembershipStatus.Cancelled,
    );
  });

  it('forbids an Author from granting', async () => {
    const token = await login('mp-author@test.local', 'passw0rd123');
    const plan = await createMembershipPlan(h.client.db, {
      tenantId,
      name: 'Monthly',
      slug: 'monthly',
      type: PlanType.Monthly,
    });
    const res = await h.app.request(`/api/admin/users/${userId}/memberships`, {
      method: 'POST',
      headers: headers(token),
      body: JSON.stringify({ planId: plan.id }),
    });
    expect(res.status).toBe(403);
  });
});
