/**
 * Agent content read integration tests (Task 10.1).
 *
 * A valid API key can list and read its own tenant's content; an invalid key is
 * rejected; another tenant's content is never visible.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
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
import { tenants } from '../../db/schema/index.js';

let h: TestHarness;
let tenantId: string;
let modelId: string;

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

const ACTOR = { actorType: ActorType.Agent, actorId: null };

/** Mints a plaintext API key for a tenant with the given scope. */
async function mintKey(tenant: string, scope: string[]) {
  const svc = createApiKeyService({
    db: h.client.db,
    salt: h.services.config.apiKeySalt,
  });
  const created = await svc.create({ tenantId: tenant, name: 'test', scope });
  return created.plaintext;
}

function svc() {
  return createContentEntryService(h.client.db);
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
});

describe('agent content list', () => {
  it('lists this tenant content with a valid key', async () => {
    await svc().createDraft({
      tenantId,
      modelId,
      title: 'A',
      slug: 'a',
      data: { title: 'A' },
      actor: ACTOR,
    });
    const key = await mintKey(tenantId, [AgentAllowedAction.ReadContent]);
    const res = await h.app.request('/api/agent/content', {
      headers: { 'x-api-key': key },
    });
    expect(res.status).toBe(200);
    const items = (await res.json()).data.items;
    expect(items.map((i: { slug: string }) => i.slug)).toEqual(['a']);
  });

  it('filters by status', async () => {
    await svc().createDraft({
      tenantId,
      modelId,
      title: 'Draft',
      slug: 'd',
      data: { title: 'Draft' },
      actor: ACTOR,
    });
    const key = await mintKey(tenantId, [AgentAllowedAction.ReadContent]);
    const draftRes = await h.app.request(
      '/api/agent/content?status=published',
      { headers: { 'x-api-key': key } },
    );
    expect((await draftRes.json()).data.items).toHaveLength(0);
  });

  it('rejects an invalid key (401)', async () => {
    const res = await h.app.request('/api/agent/content', {
      headers: { 'x-api-key': 'ak_not_a_real_key' },
    });
    expect(res.status).toBe(401);
  });

  it('rejects a missing key (401)', async () => {
    const res = await h.app.request('/api/agent/content');
    expect(res.status).toBe(401);
  });

  it('rejects a key lacking read_content scope (403)', async () => {
    const key = await mintKey(tenantId, [AgentAllowedAction.CreateDraft]);
    const res = await h.app.request('/api/agent/content', {
      headers: { 'x-api-key': key },
    });
    expect(res.status).toBe(403);
  });

  it('does not see another tenant content', async () => {
    // Entry in the seeded tenant.
    await svc().createDraft({
      tenantId,
      modelId,
      title: 'Mine',
      slug: 'mine',
      data: { title: 'Mine' },
      actor: ACTOR,
    });
    // A second tenant with its own key sees nothing from the first.
    const [other] = await h.client.db
      .insert(tenants)
      .values({ name: 'Other', slug: 'other' })
      .returning({ id: tenants.id });
    const key = await mintKey(other!.id, [AgentAllowedAction.ReadContent]);
    const res = await h.app.request('/api/agent/content', {
      headers: { 'x-api-key': key },
    });
    expect((await res.json()).data.items).toHaveLength(0);
  });
});

describe('agent content detail', () => {
  it('reads a draft with version summary', async () => {
    const entry = await svc().createDraft({
      tenantId,
      modelId,
      title: 'Detail',
      slug: 'detail',
      data: { title: 'Detail' },
      actor: ACTOR,
    });
    const key = await mintKey(tenantId, [AgentAllowedAction.ReadContent]);
    const res = await h.app.request(`/api/agent/content/${entry.id}`, {
      headers: { 'x-api-key': key },
    });
    expect(res.status).toBe(200);
    const data = (await res.json()).data;
    expect(data.slug).toBe('detail');
    expect(data.status).toBe('draft');
    expect(Array.isArray(data.versions)).toBe(true);
    expect(data.versions[0].action).toBe('initial');
  });

  it('cannot read another tenant entry (404)', async () => {
    const entry = await svc().createDraft({
      tenantId,
      modelId,
      title: 'Secret',
      slug: 'secret',
      data: { title: 'Secret' },
      actor: ACTOR,
    });
    const [other] = await h.client.db
      .insert(tenants)
      .values({ name: 'Other', slug: 'other' })
      .returning({ id: tenants.id });
    const key = await mintKey(other!.id, [AgentAllowedAction.ReadContent]);
    const res = await h.app.request(`/api/agent/content/${entry.id}`, {
      headers: { 'x-api-key': key },
    });
    expect(res.status).toBe(404);
  });
});
