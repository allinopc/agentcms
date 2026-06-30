/**
 * Order service integration tests (against the test database).
 *
 * Covers order creation (snapshot + pending), validation, the status state
 * machine (legal transitions + rejected illegal ones), remark, and tenant
 * isolation (cross-tenant ids resolve to 404).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { OrderStatus, ProductType } from '@agentcms/shared';
import { createTestDbClient, truncateAll } from '../db/test-utils/index.js';
import type { DbClient } from '../db/client.js';
import { createOrderService, type OrderService } from './order-service.js';
import { tenants, frontendUsers } from '../db/schema/index.js';
import { hashPassword } from '../auth/password.js';
import { AppError } from '../errors/app-error.js';

let client: DbClient;
let svc: OrderService;
let siteA: string;
let siteB: string;
let userA: string;

beforeAll(() => {
  client = createTestDbClient();
  svc = createOrderService({ db: client.db });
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

function baseOrder() {
  return {
    tenantId: siteA,
    userId: userA,
    productType: ProductType.MembershipPlan,
    productId: crypto.randomUUID(),
    productName: 'Monthly Plan',
    amountCents: 1990,
  };
}

describe('create', () => {
  it('creates a pending order with a snapshot + order number', async () => {
    const order = await svc.create(baseOrder());
    expect(order.status).toBe(OrderStatus.Pending);
    expect(order.productName).toBe('Monthly Plan');
    expect(order.amountCents).toBe(1990);
    expect(order.currency).toBe('CNY');
    expect(order.orderNo).toMatch(/^ORD-\d{14}-[0-9a-f]{8}$/);
    expect(order.paidAt).toBeNull();
  });

  it('rejects an invalid product type', async () => {
    await expect(
      svc.create({ ...baseOrder(), productType: 'bogus' }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it('rejects a negative amount', async () => {
    await expect(
      svc.create({ ...baseOrder(), amountCents: -1 }),
    ).rejects.toBeInstanceOf(AppError);
  });
});

describe('state machine', () => {
  it('marks an order paid and stamps paidAt', async () => {
    const order = await svc.create(baseOrder());
    const paid = await svc.markPaid(siteA, order.id);
    expect(paid.status).toBe(OrderStatus.Paid);
    expect(paid.paidAt).not.toBeNull();
  });

  it('closes a pending order and stamps closedAt', async () => {
    const order = await svc.create(baseOrder());
    const closed = await svc.close(siteA, order.id);
    expect(closed.status).toBe(OrderStatus.Closed);
    expect(closed.closedAt).not.toBeNull();
  });

  it('refunds a paid order', async () => {
    const order = await svc.create(baseOrder());
    await svc.markPaid(siteA, order.id);
    const refunded = await svc.refund(siteA, order.id);
    expect(refunded.status).toBe(OrderStatus.Refunded);
  });

  it('rejects an illegal transition (close a paid order)', async () => {
    const order = await svc.create(baseOrder());
    await svc.markPaid(siteA, order.id);
    await expect(svc.close(siteA, order.id)).rejects.toBeInstanceOf(AppError);
  });

  it('rejects refunding a pending order', async () => {
    const order = await svc.create(baseOrder());
    await expect(svc.refund(siteA, order.id)).rejects.toBeInstanceOf(AppError);
  });

  it('is idempotent when transitioning to the same status', async () => {
    const order = await svc.create(baseOrder());
    await svc.markPaid(siteA, order.id);
    const again = await svc.markPaid(siteA, order.id);
    expect(again.status).toBe(OrderStatus.Paid);
  });

  it('rejects closing an already-closed order (terminal, not a silent no-op)', async () => {
    const order = await svc.create(baseOrder());
    await svc.close(siteA, order.id);
    await expect(svc.close(siteA, order.id)).rejects.toThrow();
  });
});

describe('remark + read', () => {
  it('sets an admin remark', async () => {
    const order = await svc.create(baseOrder());
    const noted = await svc.setRemark(siteA, order.id, 'paid offline');
    expect(noted.remark).toBe('paid offline');
  });

  it('lists orders newest first, filtered by status', async () => {
    const o1 = await svc.create(baseOrder());
    await svc.create(baseOrder());
    await svc.markPaid(siteA, o1.id);
    const paid = await svc.list(siteA, { status: OrderStatus.Paid });
    expect(paid).toHaveLength(1);
    expect(paid[0]!.id).toBe(o1.id);
  });
});

describe('tenant isolation', () => {
  it('does not find an order from another tenant', async () => {
    const order = await svc.create(baseOrder());
    expect(await svc.getById(siteB, order.id)).toBeUndefined();
  });

  it('rejects transitioning a cross-tenant order (404)', async () => {
    const order = await svc.create(baseOrder());
    await expect(svc.markPaid(siteB, order.id)).rejects.toBeInstanceOf(
      AppError,
    );
  });
});
