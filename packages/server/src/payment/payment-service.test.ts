/**
 * Payment service integration tests (against the test database).
 *
 * Covers payment initiation, manual confirmation (order → paid + entitlement),
 * idempotent callback handling (replay grants nothing twice), failed-payment
 * non-authorization, and the paid-content entitlement queries.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  OrderStatus,
  PaymentStatus,
  PlanType,
  ProductType,
  PaymentPlatform,
} from '@agentcms/shared';
import { createTestDbClient, truncateAll } from '../db/test-utils/index.js';
import type { DbClient } from '../db/client.js';
import { createOrderService } from '../order/order-service.js';
import { createMembershipService } from '../membership/membership-service.js';
import { createMembershipPlan } from '../membership/membership-plan-service.js';
import {
  createPaymentService,
  hasPaidForContent,
  listPaidContentIds,
  type PaymentService,
} from './payment-service.js';
import { createProviderRegistry } from './payment-provider.js';
import { tenants, frontendUsers, payments } from '../db/schema/index.js';
import {
  paymentCallbacks,
  membershipPlans,
  memberships as membershipsTable,
} from '../db/schema/index.js';
import { hashPassword } from '../auth/password.js';
import { AppError } from '../errors/app-error.js';
import { eq } from 'drizzle-orm';

let client: DbClient;
let svc: PaymentService;
let orders: ReturnType<typeof createOrderService>;
let memberships: ReturnType<typeof createMembershipService>;
let siteA: string;
let userA: string;

beforeAll(() => {
  client = createTestDbClient();
  orders = createOrderService({ db: client.db });
  memberships = createMembershipService({ db: client.db });
  svc = createPaymentService({
    db: client.db,
    orders,
    memberships,
    providers: createProviderRegistry(),
  });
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
  const [a] = await client.db
    .insert(tenants)
    .values({ name: 'A', slug: 'site-a' })
    .returning({ id: tenants.id });
  siteA = a!.id;
  userA = await makeUser(siteA, 'a@example.com');
});

async function makePlanOrder() {
  const plan = await createMembershipPlan(client.db, {
    tenantId: siteA,
    name: 'Monthly',
    slug: 'monthly',
    type: PlanType.Monthly,
    priceCents: 1990,
  });
  const order = await orders.create({
    tenantId: siteA,
    userId: userA,
    productType: ProductType.MembershipPlan,
    productId: plan.id,
    productName: plan.name,
    amountCents: plan.priceCents,
  });
  return { plan, order };
}

describe('initiate', () => {
  it('records a pending payment for a manual order', async () => {
    const { order } = await makePlanOrder();
    const { payment } = await svc.initiate({
      tenantId: siteA,
      orderId: order.id,
      platform: PaymentPlatform.Manual,
    });
    expect(payment.status).toBe(PaymentStatus.Pending);
    expect(payment.orderId).toBe(order.id);
  });

  it('rejects initiating payment on a non-payable order', async () => {
    const { order } = await makePlanOrder();
    await orders.close(siteA, order.id);
    await expect(
      svc.initiate({
        tenantId: siteA,
        orderId: order.id,
        platform: PaymentPlatform.Manual,
      }),
    ).rejects.toBeInstanceOf(AppError);
  });
});

describe('confirmManual', () => {
  it('marks the order paid and grants the membership', async () => {
    const { plan, order } = await makePlanOrder();
    const updated = await svc.confirmManual({
      tenantId: siteA,
      orderId: order.id,
    });
    expect(updated.status).toBe(OrderStatus.Paid);
    expect(updated.paidAt).not.toBeNull();
    expect(await memberships.hasPlan(siteA, userA, plan.id)).toBe(true);
  });

  it('rejects confirming an already-closed order', async () => {
    const { order } = await makePlanOrder();
    await orders.close(siteA, order.id);
    await expect(
      svc.confirmManual({ tenantId: siteA, orderId: order.id }),
    ).rejects.toBeInstanceOf(AppError);
  });
});

describe('handleCallback idempotency', () => {
  it('grants once, recognizes a replay as duplicate', async () => {
    const { plan, order } = await makePlanOrder();
    const parsed = {
      platformTxnId: 'txn-123',
      orderId: order.id,
      success: true,
    };
    const first = await svc.handleCallback({
      tenantId: siteA,
      platform: PaymentPlatform.Stripe,
      parsed,
      payload: { raw: 1 },
    });
    expect(first).toEqual({ duplicate: false, granted: true });

    const replay = await svc.handleCallback({
      tenantId: siteA,
      platform: PaymentPlatform.Stripe,
      parsed,
      payload: { raw: 1 },
    });
    expect(replay.duplicate).toBe(true);
    expect(replay.granted).toBe(false);

    // Exactly one active membership, not two.
    const records = await memberships.listForUser(siteA, userA);
    expect(records).toHaveLength(1);
    expect(await memberships.hasPlan(siteA, userA, plan.id)).toBe(true);
  });

  it('does not grant on a failed payment callback and marks the order failed', async () => {
    const { plan, order } = await makePlanOrder();
    const result = await svc.handleCallback({
      tenantId: siteA,
      platform: PaymentPlatform.Stripe,
      parsed: { platformTxnId: 'txn-fail', orderId: order.id, success: false },
      payload: {},
    });
    expect(result.granted).toBe(false);
    expect(await memberships.hasPlan(siteA, userA, plan.id)).toBe(false);
    // A failed payment moves the order out of the payable `pending` state so it
    // doesn't linger as payable forever.
    const fresh = await orders.getById(siteA, order.id);
    expect(fresh!.status).toBe(OrderStatus.Failed);
  });

  it('refuses to grant when the callback amount underpays the order', async () => {
    const { plan, order } = await makePlanOrder();
    const result = await svc.handleCallback({
      tenantId: siteA,
      platform: PaymentPlatform.Allinpay,
      // Signature-valid notify, but 1 cent against a full-price order.
      parsed: {
        platformTxnId: 'txn-underpay',
        orderId: order.id,
        success: true,
        amountCents: 1,
      },
      payload: { trxamt: '1' },
    });
    expect(result.granted).toBe(false);
    expect(result.amountMismatch).toBe(true);
    expect(await memberships.hasPlan(siteA, userA, plan.id)).toBe(false);
    const fresh = await orders.getById(siteA, order.id);
    expect(fresh!.status).toBe(OrderStatus.Pending);
  });

  it('grants when the callback amount matches the order', async () => {
    const { plan, order } = await makePlanOrder();
    const result = await svc.handleCallback({
      tenantId: siteA,
      platform: PaymentPlatform.Allinpay,
      parsed: {
        platformTxnId: 'txn-match',
        orderId: order.id,
        success: true,
        amountCents: order.amountCents,
      },
      payload: {},
    });
    expect(result.granted).toBe(true);
    expect(await memberships.hasPlan(siteA, userA, plan.id)).toBe(true);
  });
});

describe('handleCallback atomicity (P0 transaction)', () => {
  it('rolls back the idempotency row when the grant fails, so a retry recovers', async () => {
    const { plan, order } = await makePlanOrder();
    // Plan is disabled after the order was placed but before payment lands —
    // grant() throws ValidationError mid-callback.
    await client.db
      .update(membershipPlans)
      .set({ enabled: false })
      .where(eq(membershipPlans.id, plan.id));

    const parsed = {
      platformTxnId: 'txn-recover',
      orderId: order.id,
      success: true,
    };
    // First delivery throws (disabled plan) — must NOT leave a committed
    // callback row, or the retry below would be wrongly seen as a duplicate.
    await expect(
      svc.handleCallback({
        tenantId: siteA,
        platform: PaymentPlatform.Stripe,
        parsed,
        payload: { raw: 1 },
      }),
    ).rejects.toBeInstanceOf(AppError);

    // The dedup row rolled back with the failed grant.
    const cbRows = await client.db
      .select()
      .from(paymentCallbacks)
      .where(eq(paymentCallbacks.orderId, order.id));
    expect(cbRows).toHaveLength(0);
    // Order is still payable; nothing was half-applied.
    const stillPending = await orders.getById(siteA, order.id);
    expect(stillPending!.status).toBe(OrderStatus.Pending);

    // Re-enable the plan and retry the SAME callback — it must now grant.
    await client.db
      .update(membershipPlans)
      .set({ enabled: true })
      .where(eq(membershipPlans.id, plan.id));
    const retry = await svc.handleCallback({
      tenantId: siteA,
      platform: PaymentPlatform.Stripe,
      parsed,
      payload: { raw: 1 },
    });
    expect(retry).toEqual({
      duplicate: false,
      granted: true,
      amountMismatch: undefined,
    });
    expect(await memberships.hasPlan(siteA, userA, plan.id)).toBe(true);
  });

  it('grants exactly once when a manual confirm races the gateway callback', async () => {
    const { plan, order } = await makePlanOrder();
    // Both paths target the same payable order concurrently. The FOR UPDATE
    // lock + re-check must let exactly one grant.
    const [a, b] = await Promise.allSettled([
      svc.confirmManual({ tenantId: siteA, orderId: order.id }),
      svc.handleCallback({
        tenantId: siteA,
        platform: PaymentPlatform.Stripe,
        parsed: {
          platformTxnId: 'txn-race',
          orderId: order.id,
          success: true,
          amountCents: order.amountCents,
        },
        payload: {},
      }),
    ]);
    // Neither path errors; they serialize on the lock.
    expect(a.status).toBe('fulfilled');
    expect(b.status).toBe('fulfilled');

    // Exactly one membership row, not two.
    const rows = await client.db
      .select()
      .from(membershipsTable)
      .where(eq(membershipsTable.userId, userA));
    expect(rows).toHaveLength(1);
    expect(await memberships.hasPlan(siteA, userA, plan.id)).toBe(true);
  });
});

describe('paid-content entitlement', () => {
  it('records a paid order as the content entitlement', async () => {
    const contentId = crypto.randomUUID();
    const order = await orders.create({
      tenantId: siteA,
      userId: userA,
      productType: ProductType.PaidContent,
      productId: contentId,
      productName: 'Premium article',
      amountCents: 500,
    });
    expect(await hasPaidForContent(client.db, siteA, userA, contentId)).toBe(
      false,
    );

    await svc.confirmManual({ tenantId: siteA, orderId: order.id });
    expect(await hasPaidForContent(client.db, siteA, userA, contentId)).toBe(
      true,
    );
    expect(await listPaidContentIds(client.db, siteA, userA)).toEqual([
      contentId,
    ]);

    // No membership written for paid_content.
    const rows = await client.db
      .select()
      .from(payments)
      .where(eq(payments.orderId, order.id));
    expect(rows[0]!.status).toBe(PaymentStatus.Succeeded);
  });
});
