/**
 * Membership content-access integration tests (Phase 3).
 *
 * Drives the public content API end-to-end to verify that membership state
 * gates `member` and `specific_plan` content:
 *  - a logged-in non-member is denied member content (403);
 *  - after an admin grants a plan, the same user is allowed;
 *  - specific_plan content requires the matching plan;
 *  - membership records and plans never leak across tenants.
 *
 * Uses the real grant path via the membership service (the same path an admin
 * route and, later, payment success will use).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  ContentFieldType,
  ActorType,
  ContentAccessLevel,
  PlanType,
} from '@agentcms/shared';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';
import { createContentModel } from '../../content-models/content-model-service.js';
import { createContentEntryService } from '../../content-entries/content-entry-service.js';
import { createMembershipPlan } from '../../membership/membership-plan-service.js';
import { contentEntries, tenants, memberships } from '../../db/schema/index.js';
import { eq } from 'drizzle-orm';

let h: TestHarness;
let tenantId: string;
let modelId: string;
let activeUserId: string;

const ACTOR = { actorType: ActorType.Admin, actorId: null };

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
  activeUserId = seeded.frontendUserIds.active;
  const model = await createContentModel(h.client.db, {
    tenantId,
    name: 'Post',
    slug: 'post',
    fields: [
      {
        key: 'title',
        label: 'Title',
        type: ContentFieldType.Text,
        required: true,
      },
    ],
  });
  modelId = model.id;
});

function svc() {
  return createContentEntryService(h.client.db);
}

/** Publishes an entry with a given access level and optional required plan. */
async function publishEntry(
  slug: string,
  accessLevel: string,
  requiredPlanId?: string,
) {
  const entry = await svc().createDraft({
    tenantId,
    modelId,
    title: slug,
    slug,
    data: { title: slug },
    actor: ACTOR,
  });
  await h.client.db
    .update(contentEntries)
    .set({ accessLevel, requiredPlanId: requiredPlanId ?? null })
    .where(eq(contentEntries.id, entry.id));
  await svc().publish(tenantId, entry.id, ACTOR);
  return entry;
}

async function loginUser() {
  const res = await h.app.request('/api/public/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      site: 'default',
      identifier: 'testuser',
      password: 'user12345',
    }),
  });
  return (await res.json()).data.accessToken as string;
}

describe('member-gated content', () => {
  it('denies a logged-in non-member, allows after a grant', async () => {
    await publishEntry('members-only', ContentAccessLevel.Member);
    const token = await loginUser();

    const denied = await h.app.request(
      '/api/public/content/post/members-only?site=default',
      { headers: { authorization: `Bearer ${token}` } },
    );
    expect(denied.status).toBe(403);

    // Admin grants a monthly plan via the membership service.
    const plan = await createMembershipPlan(h.client.db, {
      tenantId,
      name: 'Monthly',
      slug: 'monthly',
      type: PlanType.Monthly,
    });
    await h.services.memberships.grant({
      tenantId,
      userId: activeUserId,
      planId: plan.id,
    });

    const allowed = await h.app.request(
      '/api/public/content/post/members-only?site=default',
      { headers: { authorization: `Bearer ${token}` } },
    );
    expect(allowed.status).toBe(200);
  });

  it('denies member content to anonymous viewers', async () => {
    await publishEntry('members-only', ContentAccessLevel.Member);
    const res = await h.app.request(
      '/api/public/content/post/members-only?site=default',
    );
    expect(res.status).toBe(403);
  });

  it('allows a permanent member (no expiry)', async () => {
    await publishEntry('members-only', ContentAccessLevel.Member);
    const token = await loginUser();
    const plan = await createMembershipPlan(h.client.db, {
      tenantId,
      name: 'Lifetime',
      slug: 'lifetime',
      type: PlanType.Permanent,
    });
    const granted = await h.services.memberships.grant({
      tenantId,
      userId: activeUserId,
      planId: plan.id,
    });
    // Permanent grants carry no end date — access never lapses.
    expect(granted.endAt).toBeNull();

    const res = await h.app.request(
      '/api/public/content/post/members-only?site=default',
      { headers: { authorization: `Bearer ${token}` } },
    );
    expect(res.status).toBe(200);
  });

  it('denies a member whose window has expired', async () => {
    await publishEntry('members-only', ContentAccessLevel.Member);
    const token = await loginUser();
    const plan = await createMembershipPlan(h.client.db, {
      tenantId,
      name: 'Monthly',
      slug: 'monthly',
      type: PlanType.Monthly,
    });
    // Insert a membership whose window closed in the past: started 60 days ago,
    // ended 30 days ago. Status derives to expired, so the gate must deny.
    const now = Date.now();
    await h.client.db.insert(memberships).values({
      tenantId,
      userId: activeUserId,
      planId: plan.id,
      startAt: new Date(now - 60 * 24 * 60 * 60 * 1000),
      endAt: new Date(now - 30 * 24 * 60 * 60 * 1000),
    });

    const res = await h.app.request(
      '/api/public/content/post/members-only?site=default',
      { headers: { authorization: `Bearer ${token}` } },
    );
    expect(res.status).toBe(403);
  });
});

describe('specific-plan content', () => {
  it('requires the matching plan', async () => {
    const gold = await createMembershipPlan(h.client.db, {
      tenantId,
      name: 'Gold',
      slug: 'gold',
      type: PlanType.Monthly,
    });
    const silver = await createMembershipPlan(h.client.db, {
      tenantId,
      name: 'Silver',
      slug: 'silver',
      type: PlanType.Monthly,
    });
    await publishEntry('gold-zone', ContentAccessLevel.SpecificPlan, gold.id);
    const token = await loginUser();

    // Holding silver does not unlock gold content.
    await h.services.memberships.grant({
      tenantId,
      userId: activeUserId,
      planId: silver.id,
    });
    const denied = await h.app.request(
      '/api/public/content/post/gold-zone?site=default',
      { headers: { authorization: `Bearer ${token}` } },
    );
    expect(denied.status).toBe(403);

    // Granting gold unlocks it.
    await h.services.memberships.grant({
      tenantId,
      userId: activeUserId,
      planId: gold.id,
    });
    const allowed = await h.app.request(
      '/api/public/content/post/gold-zone?site=default',
      { headers: { authorization: `Bearer ${token}` } },
    );
    expect(allowed.status).toBe(200);
  });
});

describe('cross-tenant isolation', () => {
  it('a membership on another site never grants access here', async () => {
    await publishEntry('members-only', ContentAccessLevel.Member);
    const token = await loginUser();

    // Build a second site with its own plan, and grant THIS user (site A) a
    // membership scoped to site B — it must not satisfy site A's gate.
    const [siteB] = await h.client.db
      .insert(tenants)
      .values({ name: 'Site B', slug: 'site-b' })
      .returning({ id: tenants.id });
    const planB = await createMembershipPlan(h.client.db, {
      tenantId: siteB!.id,
      name: 'B Monthly',
      slug: 'monthly',
      type: PlanType.Monthly,
    });
    await h.services.memberships.grant({
      tenantId: siteB!.id,
      userId: activeUserId,
      planId: planB.id,
    });

    const res = await h.app.request(
      '/api/public/content/post/members-only?site=default',
      { headers: { authorization: `Bearer ${token}` } },
    );
    expect(res.status).toBe(403);
  });
});
