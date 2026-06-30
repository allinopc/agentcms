/**
 * Allinpay (SYB) webhook end-to-end integration test.
 *
 * Exercises the full inbound-callback path through the real HTTP route
 * (createPaymentWebhookRoutes), not just the service: a tenant's encrypted
 * credentials are stored via the config service, then a SYB notify is signed
 * with that tenant's key and POSTed to /api/payment/webhook/allinpay. Verifies
 * the order flips to paid on a valid signature, replays are idempotent, and a
 * tampered/bad signature is rejected without touching the order.
 *
 * No network: the test generates its own RSA key pair and signs the notify as
 * the SYB platform would, since SYB echoes our remark and signs with the same
 * merchant-configured key the provider verifies against.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import {
  OrderStatus,
  PlanType,
  ProductType,
} from '@agentcms/shared';
import { createTestHarness, type TestHarness } from '../../test-support/harness.js';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import { createMembershipPlan } from '../../membership/membership-plan-service.js';
import { hashPassword } from '../../auth/password.js';
import { frontendUsers } from '../../db/schema/index.js';
import { signParams } from '../../payment/allinpay-sign.js';

let h: TestHarness;
let tenantId: string;
let userId: string;
let privateKey: string;
let publicKey: string;

const WEBHOOK_PATH = '/api/payment/webhook/allinpay';

/** Generates a fresh RSA key pair encoded as SYB expects (bare base64 DER). */
function makeKeyPair() {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    privateKey: pair.privateKey
      .export({ type: 'pkcs8', format: 'der' })
      .toString('base64'),
    publicKey: pair.publicKey
      .export({ type: 'spki', format: 'der' })
      .toString('base64'),
  };
}

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

beforeEach(async () => {
  await truncateAll(h.client);
  const seeded = await seedDatabase(h.client.db);
  tenantId = seeded.tenantId;

  const [user] = await h.client.db
    .insert(frontendUsers)
    .values({
      tenantId,
      email: 'buyer@example.com',
      passwordHash: await hashPassword('supersecret'),
      status: 'active',
    })
    .returning({ id: frontendUsers.id });
  userId = user!.id;

  // Store this tenant's Allinpay credentials (encrypted at rest by the service).
  const keys = makeKeyPair();
  privateKey = keys.privateKey;
  publicKey = keys.publicKey;
  await h.services.allinpayConfig.upsert(tenantId, {
    cusId: 'CUS123',
    appId: 'APP123',
    signType: 'RSA2',
    gatewayUrl: 'https://syb.example.com/apiweb/unitorder/pay',
    privateKey,
    publicKey,
    enabled: true,
  });
});

/** Creates a pending membership order and returns it. */
async function makePendingOrder() {
  const plan = await createMembershipPlan(h.client.db, {
    tenantId,
    name: 'Monthly',
    slug: 'monthly',
    type: PlanType.Monthly,
    priceCents: 1990,
  });
  const order = await h.services.orders.create({
    tenantId,
    userId,
    productType: ProductType.MembershipPlan,
    productId: plan.id,
    productName: plan.name,
    amountCents: plan.priceCents,
  });
  return order;
}

/** Builds a SYB success notify for an order, signed with the tenant key. */
function signedNotify(orderId: string, overrides: Record<string, string> = {}) {
  const payload: Record<string, string> = {
    trxstatus: '0000',
    trxid: 'PLATFORM-TXN-1',
    trxamt: '1990',
    reqsn: 'NO-' + orderId.slice(0, 8),
    remark: `tenantId=${tenantId}&orderId=${orderId}`,
    ...overrides,
  };
  payload.sign = signParams(payload, privateKey, 'RSA2');
  return payload;
}

/** POSTs a form-encoded notify to the webhook route. */
function postNotify(payload: Record<string, string>) {
  return h.app.request(WEBHOOK_PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(payload).toString(),
  });
}

describe('POST /api/payment/webhook/allinpay', () => {
  it('marks the order paid on a validly-signed success notify', async () => {
    const order = await makePendingOrder();

    const res = await postNotify(signedNotify(order.id));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('success');

    const fresh = await h.services.orders.getById(tenantId, order.id);
    expect(fresh!.status).toBe(OrderStatus.Paid);
    expect(fresh!.paidAt).not.toBeNull();
  });

  it('is idempotent — a replayed notify does not double-grant', async () => {
    const order = await makePendingOrder();
    const payload = signedNotify(order.id);

    expect((await postNotify(payload)).status).toBe(200);
    const replay = await postNotify(payload);
    expect(replay.status).toBe(200);
    expect(await replay.text()).toBe('success');

    // Exactly one active membership, not two.
    const records = await h.services.memberships.listForUser(tenantId, userId);
    expect(records).toHaveLength(1);
  });

  it('rejects a tampered notify and leaves the order pending', async () => {
    const order = await makePendingOrder();
    const payload = signedNotify(order.id);
    // Tamper after signing: the signature no longer matches the body.
    const tampered = { ...payload, trxamt: '999999' };

    const res = await postNotify(tampered);
    expect(res.status).toBe(400);

    const fresh = await h.services.orders.getById(tenantId, order.id);
    expect(fresh!.status).toBe(OrderStatus.Pending);
  });

  it('acks without acting when remark carries no resolvable tenant', async () => {
    const order = await makePendingOrder();
    // No remark → route cannot resolve a tenant → acks so SYB stops retrying.
    const payload = signedNotify(order.id, { remark: '' });

    const res = await postNotify(payload);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('success');

    const fresh = await h.services.orders.getById(tenantId, order.id);
    expect(fresh!.status).toBe(OrderStatus.Pending);
  });
});
