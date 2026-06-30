/**
 * Agent version-read integration tests (Task 10.3).
 *
 * An API key with read_versions can list an entry's versions and read a single
 * snapshot — but never across tenants.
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

describe('agent version list', () => {
  it('lists versions after create + update', async () => {
    const entry = await svc().createDraft({
      tenantId,
      modelId,
      title: 'V',
      slug: 'v',
      data: { title: 'V' },
      actor: ACTOR,
    });
    await svc().updateDraft({
      tenantId,
      entryId: entry.id,
      title: 'V2',
      actor: ACTOR,
    });
    const key = await mintKey(tenantId, [AgentAllowedAction.ReadVersions]);
    const res = await h.app.request(`/api/agent/content/${entry.id}/versions`, {
      headers: { 'x-api-key': key },
    });
    expect(res.status).toBe(200);
    const items = (await res.json()).data.items;
    // initial + update.
    expect(items.map((v: { action: string }) => v.action)).toEqual([
      'initial',
      'update',
    ]);
  });

  it('rejects without read_versions scope (403)', async () => {
    const entry = await svc().createDraft({
      tenantId,
      modelId,
      title: 'V',
      slug: 'v',
      data: { title: 'V' },
      actor: ACTOR,
    });
    const key = await mintKey(tenantId, [AgentAllowedAction.ReadContent]);
    const res = await h.app.request(`/api/agent/content/${entry.id}/versions`, {
      headers: { 'x-api-key': key },
    });
    expect(res.status).toBe(403);
  });
});

describe('agent version detail', () => {
  it('reads a single version snapshot', async () => {
    const entry = await svc().createDraft({
      tenantId,
      modelId,
      title: 'V',
      slug: 'v',
      data: { title: 'V' },
      actor: ACTOR,
    });
    const key = await mintKey(tenantId, [AgentAllowedAction.ReadVersions]);
    const list = await (
      await h.app.request(`/api/agent/content/${entry.id}/versions`, {
        headers: { 'x-api-key': key },
      })
    ).json();
    const versionId = list.data.items[0].id;
    const res = await h.app.request(
      `/api/agent/content/${entry.id}/versions/${versionId}`,
      { headers: { 'x-api-key': key } },
    );
    expect(res.status).toBe(200);
    const data = (await res.json()).data;
    expect(data.id).toBe(versionId);
    expect(data.action).toBe('initial');
    expect(data.snapshot.title).toBe('V');
  });

  it('cannot read a version across tenants (404)', async () => {
    const entry = await svc().createDraft({
      tenantId,
      modelId,
      title: 'V',
      slug: 'v',
      data: { title: 'V' },
      actor: ACTOR,
    });
    const ownerKey = await mintKey(tenantId, [AgentAllowedAction.ReadVersions]);
    const list = await (
      await h.app.request(`/api/agent/content/${entry.id}/versions`, {
        headers: { 'x-api-key': ownerKey },
      })
    ).json();
    const versionId = list.data.items[0].id;

    // A different tenant's key must not resolve that version id.
    const [other] = await h.client.db
      .insert(tenants)
      .values({ name: 'Other', slug: 'other' })
      .returning({ id: tenants.id });
    const otherKey = await mintKey(other!.id, [
      AgentAllowedAction.ReadVersions,
    ]);
    const res = await h.app.request(
      `/api/agent/content/${entry.id}/versions/${versionId}`,
      { headers: { 'x-api-key': otherKey } },
    );
    expect(res.status).toBe(404);
  });
});
