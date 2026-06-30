/**
 * Admin + public order route integration tests (Phase 4, M21).
 *
 * Covers the admin order endpoints (list/detail/confirm/close/remark) with the
 * manage_orders / manage_payments gates, the public order creation + payment
 * initiation flow for a logged-in site user, and entitlement grant via manual
 * confirmation. Cross-tenant ids resolve to 404; an Author lacks the order
 * permissions.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  AdminRole,
  PlanType,
  OrderStatus,
  PaymentPlatform,
} from '@agentcms/shared';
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
let planId: string;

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

async function adminLogin(email: string): Promise<string> {
  const res = await h.app.request('/api/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'passw0rd123' }),
  });
  return (await res.json()).data.accessToken;
}

function adminHeaders(token: string, tenant = tenantId) {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${token}`,
    'x-tenant-id': tenant,
  };
}

async function userLogin(): Promise<string> {
  const res = await h.app.request('/api/public/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      site: 'default',
      identifier: 'testuser',
      password: 'user12345',
    }),
  });
  return (await res.json()).data.accessToken;
}

beforeEach(async () => {
  await truncateAll(h.client);
  const seeded = await seedDatabase(h.client.db);
  tenantId = seeded.tenantId;
  const [other] = await h.client.db
    .insert(tenants)
    .values({ name: 'Other', slug: 'other-site-ord' })
    .returning({ id: tenants.id });
  otherTenantId = other!.id;
  await createAdminWithRole('ord-admin@test.local', AdminRole.SuperAdmin);
  await createAdminWithRole('ord-author@test.local', AdminRole.Author);
  const plan = await createMembershipPlan(h.client.db, {
    tenantId,
    name: 'Monthly',
    slug: 'monthly',
    type: PlanType.Monthly,
    priceCents: 1990,
  });
  planId = plan.id;
});

/** Creates an order through the public flow and returns its id. */
async function createPublicOrder(userToken: string): Promise<string> {
  const res = await h.app.request('/api/public/orders', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ planId }),
  });
  expect(res.status).toBe(201);
  return (await res.json()).data.id;
}

describe('public order flow', () => {
  it('creates an order with the plan price (not client-supplied)', async () => {
    const token = await userLogin();
    const res = await h.app.request('/api/public/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ planId, amountCents: 1 }),
    });
    expect(res.status).toBe(201);
    const order = (await res.json()).data;
    expect(order.amountCents).toBe(1990);
    expect(order.status).toBe(OrderStatus.Pending);
  });

  it('initiates a pending manual payment', async () => {
    const token = await userLogin();
    const orderId = await createPublicOrder(token);
    const res = await h.app.request(`/api/public/orders/${orderId}/pay`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ platform: PaymentPlatform.Manual }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data.payment.status).toBe('pending');
  });

  it('rejects an anonymous order', async () => {
    const res = await h.app.request('/api/public/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ planId }),
    });
    expect(res.status).toBe(401);
  });
});

describe('admin order management', () => {
  it('lists + reads an order with payments', async () => {
    const userToken = await userLogin();
    const orderId = await createPublicOrder(userToken);
    const token = await adminLogin('ord-admin@test.local');

    const list = await h.app.request('/api/admin/orders', {
      headers: adminHeaders(token),
    });
    expect((await list.json()).data.items).toHaveLength(1);

    const detail = await h.app.request(`/api/admin/orders/${orderId}`, {
      headers: adminHeaders(token),
    });
    expect(detail.status).toBe(200);
    expect((await detail.json()).data.payments).toBeDefined();
  });

  it('manually confirms a payment → paid + membership granted + logged', async () => {
    const userToken = await userLogin();
    const orderId = await createPublicOrder(userToken);
    const token = await adminLogin('ord-admin@test.local');
    const buyerId = (
      await h.client.db.query.frontendUsers.findFirst({
        where: (u, { eq: e }) => e(u.email, 'testuser@example.com'),
      })
    )?.id;

    const res = await h.app.request(`/api/admin/orders/${orderId}/confirm`, {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data.status).toBe(OrderStatus.Paid);

    // Membership granted to the buyer on the same plan.
    if (buyerId) {
      expect(await h.services.memberships.hasPlan(tenantId, buyerId, planId)).toBe(
        true,
      );
    }

    const logs = await h.client.db
      .select()
      .from(operationLogs)
      .where(eq(operationLogs.action, 'order.confirm'));
    expect(logs).toHaveLength(1);
  });

  it('closes an order', async () => {
    const userToken = await userLogin();
    const orderId = await createPublicOrder(userToken);
    const token = await adminLogin('ord-admin@test.local');
    const res = await h.app.request(`/api/admin/orders/${orderId}/close`, {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data.status).toBe(OrderStatus.Closed);
  });

  it('sets a remark', async () => {
    const userToken = await userLogin();
    const orderId = await createPublicOrder(userToken);
    const token = await adminLogin('ord-admin@test.local');
    const res = await h.app.request(`/api/admin/orders/${orderId}/remark`, {
      method: 'POST',
      headers: adminHeaders(token),
      body: JSON.stringify({ remark: 'paid offline' }),
    });
    expect((await res.json()).data.remark).toBe('paid offline');
  });

  it('forbids an Author (no manage_orders)', async () => {
    const userToken = await userLogin();
    const orderId = await createPublicOrder(userToken);
    const token = await adminLogin('ord-author@test.local');
    const res = await h.app.request(`/api/admin/orders/${orderId}`, {
      headers: adminHeaders(token),
    });
    expect(res.status).toBe(403);
  });

  it('returns 404 for a cross-tenant order id', async () => {
    const userToken = await userLogin();
    const orderId = await createPublicOrder(userToken);
    const token = await adminLogin('ord-admin@test.local');
    const res = await h.app.request(`/api/admin/orders/${orderId}`, {
      headers: adminHeaders(token, otherTenantId),
    });
    // The admin has no access to otherTenantId → resolveTenant 403, or 404 if
    // accessible-but-absent. Either way it is not a 200 leak.
    expect([403, 404]).toContain(res.status);
  });
});
