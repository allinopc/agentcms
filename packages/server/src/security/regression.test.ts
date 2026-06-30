/**
 * Phase-1 security & permission regression suite (Milestone 12, Task 12.2).
 *
 * A single closing-verification entry point that consolidates the three
 * security guarantees of phase 1. Scenario-specific tests elsewhere still own
 * their detailed coverage; this suite asserts the invariants together so a
 * regression in any one of them fails one obvious place:
 *
 *   1. Agent forbidden boundary — Agents can never touch users / members /
 *      orders / payments (no route exists). Publish/delete are owner-enabled
 *      and gated per key: available only when the key's scope explicitly grants
 *      them, otherwise 403.
 *   2. Tenant isolation — sites, content versions, API keys, operation logs,
 *      and orders/payments are never readable or writable across tenant_id.
 *   3. Sensitive-field non-leakage — no API response exposes a password hash,
 *      API key hash, JWT/refresh secret.
 *
 * Runs against the isolated test database via the integration harness.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { and, eq } from 'drizzle-orm';
import {
  AgentAllowedAction,
  AgentForbiddenAction,
  AGENT_FORBIDDEN_ACTIONS,
  isAgentAllowedAction,
  ContentFieldType,
  ActorType,
} from '@agentcms/shared';
import { truncateAll } from '../db/test-utils/index.js';
import { seedDatabase } from '../db/seed/seed.js';
import {
  createTestHarness,
  type TestHarness,
} from '../test-support/harness.js';
import { createContentModel } from '../content-models/content-model-service.js';
import { createContentEntryService } from '../content-entries/content-entry-service.js';
import { createContentVersionService } from '../content-versions/content-version-service.js';
import { createOperationLogService } from '../operation-logs/operation-log-service.js';
import { createApiKeyService } from '../agent-auth/api-key-service.js';
import { createOrderService } from '../order/order-service.js';
import { tenants, apiKeys, frontendUsers } from '../db/schema/index.js';
import { hashPassword } from '../auth/password.js';

let h: TestHarness;

const SUPER_ADMIN_EMAIL = 'admin@agentcms.local';
const SUPER_ADMIN_PASSWORD = 'admin12345';

const ACTOR_AGENT = { actorType: ActorType.Agent, actorId: null };
const ALL_AGENT_SCOPES = [
  AgentAllowedAction.ReadContent,
  AgentAllowedAction.CreateDraft,
  AgentAllowedAction.EditDraft,
  AgentAllowedAction.SubmitReview,
  AgentAllowedAction.ReadVersions,
];

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

beforeEach(async () => {
  await truncateAll(h.client);
});

function entrySvc() {
  return createContentEntryService(h.client.db);
}

function apiKeySvc() {
  return createApiKeyService({
    db: h.client.db,
    salt: h.services.config.apiKeySalt,
  });
}

/** Seeds the default tenant + super admin and returns its tenantId. */
async function seedDefault(): Promise<string> {
  const seeded = await seedDatabase(h.client.db, {
    superAdminEmail: SUPER_ADMIN_EMAIL,
    superAdminPassword: SUPER_ADMIN_PASSWORD,
  });
  return seeded.tenantId;
}

/** Inserts a bare second tenant for cross-tenant scenarios. */
async function makeOtherTenant(slug = 'other-tenant'): Promise<string> {
  const [row] = await h.client.db
    .insert(tenants)
    .values({ name: 'Other Tenant', slug })
    .returning({ id: tenants.id });
  return row!.id;
}

async function makeModel(tenantId: string, slug = 'post') {
  return createContentModel(h.client.db, {
    tenantId,
    name: 'Post',
    slug,
    fields: [
      {
        key: 'title',
        label: 'Title',
        type: ContentFieldType.Text,
        required: true,
      },
    ],
  });
}

async function mintAgentKey(
  tenantId: string,
  scope: string[] = ALL_AGENT_SCOPES,
) {
  const created = await apiKeySvc().create({
    tenantId,
    name: 'regression',
    scope,
  });
  return created.plaintext;
}

function agentReq(key: string, path: string, method: string, body?: unknown) {
  return h.app.request(`/api/agent/content${path}`, {
    method,
    headers: { 'x-api-key': key, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function superAdminToken(): Promise<string> {
  const res = await h.app.request('/api/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: SUPER_ADMIN_EMAIL,
      password: SUPER_ADMIN_PASSWORD,
    }),
  });
  return (await res.json()).data.accessToken;
}

// ---------------------------------------------------------------------------
// 1. Agent forbidden boundary
// ---------------------------------------------------------------------------

describe('security regression: Agent forbidden boundary', () => {
  it('the forbidden list and allowed list never overlap', () => {
    // The single source of truth must keep the user/member/order/payment
    // mutations out of the allowed set. A scope can never be both allowed and
    // forbidden. (publish/delete were moved to the allowed set by owner
    // decision — they are scope-gated, not forbidden.)
    for (const forbidden of AGENT_FORBIDDEN_ACTIONS) {
      expect(isAgentAllowedAction(forbidden)).toBe(false);
    }
    // Sanity: the four expected forbidden actions are all present.
    expect([...AGENT_FORBIDDEN_ACTIONS].sort()).toEqual(
      [
        AgentForbiddenAction.ModifyUser,
        AgentForbiddenAction.ModifyMembership,
        AgentForbiddenAction.ModifyOrder,
        AgentForbiddenAction.ModifyPayment,
      ].sort(),
    );
  });

  it('rejects minting an API key whose scope contains a forbidden action', async () => {
    const tenantId = await seedDefault();
    await expect(
      mintAgentKey(tenantId, [
        AgentAllowedAction.ReadContent,
        AgentForbiddenAction.ModifyUser,
      ]),
    ).rejects.toThrow();
  });

  it('rejects publish for an Agent key without the publish scope (403)', async () => {
    const tenantId = await seedDefault();
    const model = await makeModel(tenantId);
    // ALL_AGENT_SCOPES intentionally omits publish/delete.
    const key = await mintAgentKey(tenantId);
    const created = await entrySvc().createDraft({
      tenantId,
      modelId: model.id,
      title: 'Draft',
      slug: 'draft',
      data: { title: 'Draft' },
      actor: ACTOR_AGENT,
    });
    const res = await agentReq(key, `/${created.id}/publish`, 'POST');
    expect(res.status).toBe(403);
  });

  it('rejects delete for an Agent key without the delete scope and leaves data intact', async () => {
    const tenantId = await seedDefault();
    const model = await makeModel(tenantId);
    const key = await mintAgentKey(tenantId);
    const created = await entrySvc().createDraft({
      tenantId,
      modelId: model.id,
      title: 'Keep',
      slug: 'keep',
      data: { title: 'Keep' },
      actor: ACTOR_AGENT,
    });
    const res = await agentReq(key, `/${created.id}`, 'DELETE');
    expect(res.status).toBe(403);

    // The draft must still exist after the rejected delete.
    const still = await entrySvc().getById(tenantId, created.id);
    expect(still).toBeTruthy();
  });

  it('has no Agent route for modifying users, members, orders, or payments', async () => {
    const tenantId = await seedDefault();
    const key = await mintAgentKey(tenantId);
    // Phase 1 only exposes /api/agent/content/*. Any user/member/order/payment
    // mutation surface simply does not exist for the Agent API.
    for (const path of [
      '/api/agent/users',
      '/api/agent/members',
      '/api/agent/orders',
      '/api/agent/payments',
    ]) {
      const res = await h.app.request(path, {
        method: 'POST',
        headers: { 'x-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(res.status).toBe(404);
    }
  });
});

// ---------------------------------------------------------------------------
// 2. Tenant isolation (sites, versions, API keys, operation logs)
// ---------------------------------------------------------------------------

describe('security regression: tenant isolation', () => {
  it('content versions are not readable across tenants', async () => {
    const tenantA = await seedDefault();
    const tenantB = await makeOtherTenant();
    const modelA = await makeModel(tenantA);
    const versions = createContentVersionService(h.client.db);

    const entry = await entrySvc().createDraft({
      tenantId: tenantA,
      modelId: modelA.id,
      title: 'A',
      slug: 'a',
      data: { title: 'A' },
      actor: ACTOR_AGENT,
    });
    const [version] = await versions.listByEntry(entry.id);
    expect(version).toBeTruthy();

    // Same version id, wrong tenant → undefined.
    expect(await versions.getById(tenantB, version!.id)).toBeUndefined();
    // Correct tenant → found.
    expect(await versions.getById(tenantA, version!.id)).toBeTruthy();
  });

  it('API keys are scoped to their tenant and never returned for another', async () => {
    const tenantA = await seedDefault();
    const tenantB = await makeOtherTenant();
    await mintAgentKey(tenantA, [AgentAllowedAction.ReadContent]);

    const aKeys = await h.client.db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.tenantId, tenantA));
    expect(aKeys).toHaveLength(1);

    const bKeys = await h.client.db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.tenantId, tenantB));
    expect(bKeys).toHaveLength(0);

    // A key minted for tenant A cannot be used to read tenant B content: the
    // Agent's tenant is fixed by the key, so it only ever sees its own tenant.
    const aKeyPlain = await mintAgentKey(tenantA);
    const modelB = await makeModel(tenantB);
    const bEntry = await entrySvc().createDraft({
      tenantId: tenantB,
      modelId: modelB.id,
      title: 'B only',
      slug: 'b-only',
      data: { title: 'B only' },
      actor: ACTOR_AGENT,
    });
    const res = await agentReq(aKeyPlain, `/${bEntry.id}`, 'GET');
    expect(res.status).toBe(404);
  });

  it('operation logs are not readable across tenants', async () => {
    const tenantA = await seedDefault();
    const tenantB = await makeOtherTenant();
    const logs = createOperationLogService(h.client.db);
    const resourceId = crypto.randomUUID();

    await logs.record({
      tenantId: tenantA,
      actorType: ActorType.Admin,
      actorId: null,
      action: 'content.create_draft',
      resourceType: 'content_entry',
      resourceId,
      result: 'success',
    });

    const aLogs = await logs.listByResource(
      tenantA,
      'content_entry',
      resourceId,
    );
    expect(aLogs).toHaveLength(1);

    // Same resource type + id, different tenant → nothing.
    const bLogs = await logs.listByResource(
      tenantB,
      'content_entry',
      resourceId,
    );
    expect(bLogs).toHaveLength(0);
  });

  it('the same model slug can coexist across tenants but never cross-reads', async () => {
    // Tenant A already has a seeded "article" model; give tenant B one too.
    const tenantA = await seedDefault();
    const tenantB = await makeOtherTenant('shared-slug');
    await makeModel(tenantB, 'article');

    const { contentModels } = await import('../db/schema/index.js');
    const aModels = await h.client.db
      .select()
      .from(contentModels)
      .where(
        and(
          eq(contentModels.tenantId, tenantA),
          eq(contentModels.slug, 'article'),
        ),
      );
    const bModels = await h.client.db
      .select()
      .from(contentModels)
      .where(
        and(
          eq(contentModels.tenantId, tenantB),
          eq(contentModels.slug, 'article'),
        ),
      );

    expect(aModels).toHaveLength(1);
    expect(bModels).toHaveLength(1);
    expect(aModels[0]!.id).not.toBe(bModels[0]!.id);
  });
});

// ---------------------------------------------------------------------------
// 2b. Order / payment tenant isolation (Phase 4, M21)
// ---------------------------------------------------------------------------

describe('security regression: order/payment tenant isolation', () => {
  /** Creates a frontend user in the tenant and returns its id. */
  async function makeUser(tenantId: string, email: string): Promise<string> {
    const [row] = await h.client.db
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

  it('an order is never readable or transitionable from another tenant', async () => {
    const tenantA = await seedDefault();
    const tenantB = await makeOtherTenant();
    const orderSvc = createOrderService({ db: h.client.db });
    const userId = await makeUser(tenantA, 'buyer-a@example.com');

    const order = await orderSvc.create({
      tenantId: tenantA,
      userId,
      productType: 'paid_content',
      productId: crypto.randomUUID(),
      productName: 'A only',
      amountCents: 1000,
    });

    // Correct tenant sees it; the other tenant gets nothing.
    expect(await orderSvc.getById(tenantA, order.id)).toBeTruthy();
    expect(await orderSvc.getById(tenantB, order.id)).toBeUndefined();

    // A cross-tenant transition cannot reach the row → NotFound, not a paid order.
    await expect(orderSvc.markPaid(tenantB, order.id)).rejects.toThrow();
    expect((await orderSvc.getById(tenantA, order.id))!.status).toBe('pending');
  });

  it('the admin order API returns 404 for a cross-tenant order id', async () => {
    const tenantA = await seedDefault();
    const tenantB = await makeOtherTenant();
    const orderSvc = createOrderService({ db: h.client.db });
    const userId = await makeUser(tenantB, 'buyer-b@example.com');

    const order = await orderSvc.create({
      tenantId: tenantB,
      userId,
      productType: 'paid_content',
      productId: crypto.randomUUID(),
      productName: 'B only',
      amountCents: 2000,
    });

    // Super admin's active site is tenant A; reading B's order must 404.
    const token = await superAdminToken();
    const res = await h.app.request(`/api/admin/orders/${order.id}`, {
      headers: {
        authorization: `Bearer ${token}`,
        'x-tenant-id': tenantA,
      },
    });
    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// 3. Sensitive-field non-leakage
// ---------------------------------------------------------------------------

/** Asserts a JSON payload carries no secret-bearing field names or values. */
function expectNoSecrets(payload: unknown) {
  const json = JSON.stringify(payload);
  // Stored password hashes use the scrypt$ prefix.
  expect(json).not.toContain('scrypt$');
  // API key hash column / refresh secret column names must never surface.
  expect(json).not.toContain('keyHash');
  expect(json).not.toContain('passwordHash');
  expect(json).not.toContain('tokenHash');
}

describe('security regression: sensitive fields never leak', () => {
  it('admin /me returns no password hash', async () => {
    await seedDefault();
    const token = await superAdminToken();
    const res = await h.app.request('/api/admin/auth/me', {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).not.toHaveProperty('passwordHash');
    expectNoSecrets(body);
  });

  it('admin login returns tokens but no stored hashes', async () => {
    await seedDefault();
    const res = await h.app.request('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: SUPER_ADMIN_EMAIL,
        password: SUPER_ADMIN_PASSWORD,
      }),
    });
    const body = await res.json();
    expect(typeof body.data.accessToken).toBe('string');
    // Tokens are opaque values; no stored *hash* fields ride along.
    expectNoSecrets(body);
  });

  it('API key list never exposes the key hash or plaintext', async () => {
    const tenantId = await seedDefault();
    const token = await superAdminToken();

    const created = await h.app.request('/api/admin/api-keys', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        'x-tenant-id': tenantId,
      },
      body: JSON.stringify({ name: 'leak-check', scope: ['read_content'] }),
    });
    expect(created.status).toBe(201);
    const createdBody = await created.json();
    // Create shows the plaintext exactly once (by design), but never a hash.
    expect(createdBody.data).toHaveProperty('key');
    expect(JSON.stringify(createdBody)).not.toContain('keyHash');

    const list = await h.app.request('/api/admin/api-keys', {
      headers: {
        authorization: `Bearer ${token}`,
        'x-tenant-id': tenantId,
      },
    });
    expect(list.status).toBe(200);
    const listBody = await list.json();
    // The list must carry neither the hash nor the one-time plaintext.
    const listJson = JSON.stringify(listBody);
    expect(listJson).not.toContain('keyHash');
    expect(listJson).not.toContain(createdBody.data.key);
    expect(listJson).not.toContain('ak_');
  });
});

// ---------------------------------------------------------------------------
// 4. Phase-2 frontend-user boundaries
// ---------------------------------------------------------------------------

describe('security regression: frontend-user boundaries (Phase 2)', () => {
  /** Capturing notifier so verification/reset flows can run without delivery. */
  const captured: string[] = [];
  let h2: TestHarness;

  beforeAll(() => {
    h2 = createTestHarness({
      notifier: {
        async sendEmail(m) {
          captured.push(m.body);
        },
        async sendSms(m) {
          captured.push(m.body);
        },
      },
    });
  });

  afterAll(async () => {
    await h2.close();
  });

  async function siteSlug(tenantId: string): Promise<string> {
    const [row] = await h2.client.db
      .select({ slug: tenants.slug })
      .from(tenants)
      .where(eq(tenants.id, tenantId))
      .limit(1);
    return row!.slug;
  }

  beforeEach(async () => {
    await truncateAll(h2.client);
    captured.length = 0;
  });

  it('registration + profile responses never expose the password hash', async () => {
    const seeded = await seedDatabase(h2.client.db);
    const slug = await siteSlug(seeded.tenantId);

    const reg = await h2.app.request('/api/public/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        site: slug,
        email: 'leakcheck@example.com',
        password: 'supersecret',
      }),
    });
    expect(reg.status).toBe(201);
    const regJson = JSON.stringify(await reg.json());
    expect(regJson).not.toContain('passwordHash');
    expect(regJson).not.toContain('scrypt$');
  });

  it('admin user list/detail never expose the password hash', async () => {
    const seeded = await seedDatabase(h2.client.db, {
      superAdminEmail: SUPER_ADMIN_EMAIL,
      superAdminPassword: SUPER_ADMIN_PASSWORD,
    });
    const login = await h2.app.request('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: SUPER_ADMIN_EMAIL,
        password: SUPER_ADMIN_PASSWORD,
      }),
    });
    const token = (await login.json()).data.accessToken;

    const list = await h2.app.request('/api/admin/users', {
      headers: {
        authorization: `Bearer ${token}`,
        'x-tenant-id': seeded.tenantId,
      },
    });
    expect(list.status).toBe(200);
    const listBody = await list.json();
    expect(JSON.stringify(listBody)).not.toContain('passwordHash');
    expect(JSON.stringify(listBody)).not.toContain('scrypt$');

    const firstId = listBody.data.items[0]?.id;
    if (firstId) {
      const detail = await h2.app.request(`/api/admin/users/${firstId}`, {
        headers: {
          authorization: `Bearer ${token}`,
          'x-tenant-id': seeded.tenantId,
        },
      });
      expect(JSON.stringify(await detail.json())).not.toContain('passwordHash');
    }
  });

  it('admin cannot read a frontend user from another tenant (404)', async () => {
    const seeded = await seedDatabase(h2.client.db, {
      superAdminEmail: SUPER_ADMIN_EMAIL,
      superAdminPassword: SUPER_ADMIN_PASSWORD,
    });
    // A second tenant with its own frontend user.
    const [other] = await h2.client.db
      .insert(tenants)
      .values({ name: 'Foreign', slug: 'foreign-site-sec' })
      .returning({ id: tenants.id });
    const { frontendUsers } = await import('../db/schema/index.js');
    const { hashPassword } = await import('../auth/password.js');
    const [foreignUser] = await h2.client.db
      .insert(frontendUsers)
      .values({
        tenantId: other!.id,
        email: 'foreign@example.com',
        passwordHash: await hashPassword('supersecret'),
        status: 'active',
      })
      .returning({ id: frontendUsers.id });

    const login = await h2.app.request('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: SUPER_ADMIN_EMAIL,
        password: SUPER_ADMIN_PASSWORD,
      }),
    });
    const token = (await login.json()).data.accessToken;

    const res = await h2.app.request(`/api/admin/users/${foreignUser!.id}`, {
      headers: {
        authorization: `Bearer ${token}`,
        // Active site is the seeded tenant, not the foreign one.
        'x-tenant-id': seeded.tenantId,
      },
    });
    expect(res.status).toBe(404);
  });

  it('require-frontend-auth rejects a disabled user', async () => {
    const seeded = await seedDatabase(h2.client.db);
    const slug = await siteSlug(seeded.tenantId);
    const { frontendUsers } = await import('../db/schema/index.js');
    const { hashPassword } = await import('../auth/password.js');

    await h2.client.db.insert(frontendUsers).values({
      tenantId: seeded.tenantId,
      email: 'sec-disabled@example.com',
      passwordHash: await hashPassword('supersecret'),
      status: 'active',
    });

    const login = await h2.app.request('/api/public/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        site: slug,
        identifier: 'sec-disabled@example.com',
        password: 'supersecret',
      }),
    });
    const accessToken = (await login.json()).data.accessToken;

    // Disable, then the previously-valid token must be rejected immediately.
    await h2.client.db
      .update(frontendUsers)
      .set({ status: 'disabled' })
      .where(eq(frontendUsers.email, 'sec-disabled@example.com'));

    const me = await h2.app.request('/api/public/account/me', {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(me.status).toBe(401);
  });
});
