/**
 * Agent draft-write integration tests (Task 10.2).
 *
 * Agents can create drafts (always status=draft, never published from the
 * body), edit drafts, and submit for review. Publish and delete are available
 * only to a key whose scope explicitly grants them (owner decision); a key
 * without those scopes is rejected with 403.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  AgentAllowedAction,
  ContentFieldType,
  ActorType,
} from '@agentcms/shared';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';
import { createContentModel } from '../../content-models/content-model-service.js';
import { createContentEntryService } from '../../content-entries/content-entry-service.js';
import { createApiKeyService } from '../../agent-auth/api-key-service.js';
import { contentEntries } from '../../db/schema/index.js';

let h: TestHarness;
let tenantId: string;
let modelId: string;
let key: string;

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

const ACTOR = { actorType: ActorType.Agent, actorId: null };
const ALL_SCOPES = [
  AgentAllowedAction.ReadContent,
  AgentAllowedAction.CreateDraft,
  AgentAllowedAction.EditDraft,
  AgentAllowedAction.SubmitReview,
  AgentAllowedAction.ReadVersions,
];

async function mintKey(scope: string[] = ALL_SCOPES) {
  const svc = createApiKeyService({
    db: h.client.db,
    salt: h.services.config.apiKeySalt,
  });
  const created = await svc.create({ tenantId, name: 'test', scope });
  return created.plaintext;
}

function svc() {
  return createContentEntryService(h.client.db);
}

function agentReq(path: string, method: string, body?: unknown) {
  return h.app.request(`/api/agent/content${path}`, {
    method,
    headers: { 'x-api-key': key, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Collection endpoint (POST create) — no trailing slash. */
function createReq(body: unknown) {
  return h.app.request('/api/agent/content', {
    method: 'POST',
    headers: { 'x-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(async () => {
  await truncateAll(h.client);
  const seeded = await seedDatabase(h.client.db);
  tenantId = seeded.tenantId;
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
  key = await mintKey();
});

describe('agent create draft', () => {
  it('creates content as draft', async () => {
    const res = await createReq({
      modelId,
      title: 'New',
      slug: 'new',
      data: { title: 'New' },
    });
    expect(res.status).toBe(201);
    const data = (await res.json()).data;
    expect(data.status).toBe('draft');
    expect(data.reviewStatus).toBe('not_submitted');
  });

  it('ignores a status=published in the body (stays draft)', async () => {
    const res = await createReq({
      modelId,
      title: 'Sneaky',
      slug: 'sneaky',
      data: { title: 'Sneaky' },
      status: 'published',
      reviewStatus: 'approved',
    });
    expect(res.status).toBe(201);
    const data = (await res.json()).data;
    expect(data.status).toBe('draft');
    expect(data.reviewStatus).toBe('not_submitted');
  });

  it('rejects a create without create_draft scope (403)', async () => {
    key = await mintKey([AgentAllowedAction.ReadContent]);
    const res = await createReq({
      modelId,
      title: 'x',
      slug: 'x',
      data: { title: 'x' },
    });
    expect(res.status).toBe(403);
  });

  it('validates field data (400 on missing required)', async () => {
    const res = await createReq({
      modelId,
      title: 'NoTitle',
      slug: 'no-title',
      data: {},
    });
    expect(res.status).toBe(400);
  });
});

describe('agent edit draft', () => {
  it('edits a draft', async () => {
    const created = await svc().createDraft({
      tenantId,
      modelId,
      title: 'Old',
      slug: 'old',
      data: { title: 'Old' },
      actor: ACTOR,
    });
    const res = await agentReq(`/${created.id}`, 'PATCH', { title: 'Updated' });
    expect(res.status).toBe(200);
    expect((await res.json()).data.title).toBe('Updated');
  });

  it('cannot edit a published entry (409)', async () => {
    const created = await svc().createDraft({
      tenantId,
      modelId,
      title: 'Pub',
      slug: 'pub',
      data: { title: 'Pub' },
      actor: ACTOR,
    });
    // Publish via the service (an admin action) so the entry is locked.
    await svc().publish(tenantId, created.id, {
      actorType: ActorType.Admin,
      actorId: null,
    });
    const res = await agentReq(`/${created.id}`, 'PATCH', { title: 'Nope' });
    expect(res.status).toBe(409);
  });
});

describe('agent submit for review', () => {
  it('submits a draft (review_status=pending)', async () => {
    const created = await svc().createDraft({
      tenantId,
      modelId,
      title: 'ToReview',
      slug: 'to-review',
      data: { title: 'ToReview' },
      actor: ACTOR,
    });
    const res = await agentReq(`/${created.id}/submit`, 'POST');
    expect(res.status).toBe(200);
    const data = (await res.json()).data;
    expect(data.reviewStatus).toBe('pending');
    expect(data.status).toBe('draft');
  });

  it('rejects submit without submit_review scope (403)', async () => {
    const created = await svc().createDraft({
      tenantId,
      modelId,
      title: 'X',
      slug: 'x2',
      data: { title: 'X' },
      actor: ACTOR,
    });
    key = await mintKey([AgentAllowedAction.CreateDraft]);
    const res = await agentReq(`/${created.id}/submit`, 'POST');
    expect(res.status).toBe(403);
  });
});

describe('agent publish + delete (scope-gated)', () => {
  it('publishes when the key has the publish scope', async () => {
    const created = await svc().createDraft({
      tenantId,
      modelId,
      title: 'P',
      slug: 'p',
      data: { title: 'P' },
      actor: ACTOR,
    });
    key = await mintKey([AgentAllowedAction.Publish]);
    const res = await agentReq(`/${created.id}/publish`, 'POST');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.status).toBe('published');
  });

  it('rejects publish when the key lacks the publish scope (403)', async () => {
    const created = await svc().createDraft({
      tenantId,
      modelId,
      title: 'P2',
      slug: 'p2',
      data: { title: 'P2' },
      actor: ACTOR,
    });
    key = await mintKey([AgentAllowedAction.CreateDraft]);
    const res = await agentReq(`/${created.id}/publish`, 'POST');
    expect(res.status).toBe(403);
  });

  it('soft-deletes when the key has the delete scope (tombstone, versions kept)', async () => {
    const created = await svc().createDraft({
      tenantId,
      modelId,
      title: 'Gone',
      slug: 'gone',
      data: { title: 'Gone' },
      actor: ACTOR,
    });
    key = await mintKey([AgentAllowedAction.DeleteContent]);
    const res = await agentReq(`/${created.id}`, 'DELETE');
    expect(res.status).toBe(200);

    // The row is tombstoned, not hard-deleted: still present with deletedAt set
    // (so it can be restored) but invisible to normal reads.
    const [row] = await h.client.db
      .select()
      .from(contentEntries)
      .where(eq(contentEntries.id, created.id))
      .limit(1);
    expect(row).toBeTruthy();
    expect(row!.deletedAt).not.toBeNull();
    expect(await svc().getById(tenantId, created.id)).toBeUndefined();
  });

  it('rejects delete when the key lacks the delete scope and leaves data intact', async () => {
    const created = await svc().createDraft({
      tenantId,
      modelId,
      title: 'Keep',
      slug: 'keep',
      data: { title: 'Keep' },
      actor: ACTOR,
    });
    key = await mintKey([AgentAllowedAction.CreateDraft]);
    const res = await agentReq(`/${created.id}`, 'DELETE');
    expect(res.status).toBe(403);

    // The entry must still exist.
    const [row] = await h.client.db
      .select()
      .from(contentEntries)
      .where(eq(contentEntries.id, created.id))
      .limit(1);
    expect(row).toBeTruthy();
  });
});
