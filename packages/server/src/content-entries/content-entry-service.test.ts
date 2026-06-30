/**
 * Content entry service tests (against the test database).
 *
 * Covers the draft/review/publish lifecycle, data validation wiring, edit
 * guards (draft editable, published not), tenant isolation, and the version
 * trail recorded at each action (Task 8.2).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  ContentFieldType,
  ActorType,
  ContentStatus,
  ReviewStatus,
} from '@agentcms/shared';
import { createTestDbClient, truncateAll } from '../db/test-utils/index.js';
import type { DbClient } from '../db/client.js';
import { createContentEntryService } from './content-entry-service.js';
import { createContentVersionService } from '../content-versions/content-version-service.js';
import { createContentModel } from '../content-models/content-model-service.js';
import { tenants } from '../db/schema/index.js';

let client: DbClient;
let siteA: string;
let siteB: string;
let modelA: string;

const ADMIN = {
  actorType: ActorType.Admin,
  actorId: '11111111-1111-1111-1111-111111111111',
};

beforeAll(() => {
  client = createTestDbClient();
});

afterAll(async () => {
  await client.close();
});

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
  const model = await createContentModel(client.db, {
    tenantId: siteA,
    name: 'Article',
    slug: 'article',
    fields: [
      {
        key: 'title',
        label: 'Title',
        type: ContentFieldType.Text,
        required: true,
      },
      { key: 'views', label: 'Views', type: ContentFieldType.Number },
    ],
  });
  modelA = model.id;
});

function service() {
  return createContentEntryService(client.db);
}

describe('createDraft', () => {
  it('creates a draft with default statuses and correct scope', async () => {
    const entry = await service().createDraft({
      tenantId: siteA,
      modelId: modelA,
      title: 'Hello',
      slug: 'hello',
      data: { title: 'Hello', views: 3 },
      actor: ADMIN,
    });
    expect(entry.status).toBe(ContentStatus.Draft);
    expect(entry.reviewStatus).toBe(ReviewStatus.NotSubmitted);
    expect(entry.tenantId).toBe(siteA);
    expect(entry.modelId).toBe(modelA);
    expect(entry.authorId).toBe(ADMIN.actorId);
  });

  it('rejects data that fails model validation (missing required)', async () => {
    await expect(
      service().createDraft({
        tenantId: siteA,
        modelId: modelA,
        title: 'No body',
        slug: 'no-body',
        data: { views: 1 },
        actor: ADMIN,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects an unknown field in data', async () => {
    await expect(
      service().createDraft({
        tenantId: siteA,
        modelId: modelA,
        title: 'x',
        slug: 'x',
        data: { title: 'x', surprise: true },
        actor: ADMIN,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('records an initial version on create', async () => {
    const entry = await service().createDraft({
      tenantId: siteA,
      modelId: modelA,
      title: 'Hello',
      slug: 'hello',
      data: { title: 'Hello' },
      actor: ADMIN,
    });
    const versions = await createContentVersionService(client.db).listByEntry(
      entry.id,
    );
    expect(versions).toHaveLength(1);
    expect(versions[0]!.action).toBe('initial');
  });
});

describe('updateDraft', () => {
  it('edits a draft and records an update version', async () => {
    const svc = service();
    const entry = await svc.createDraft({
      tenantId: siteA,
      modelId: modelA,
      title: 'Hello',
      slug: 'hello',
      data: { title: 'Hello' },
      actor: ADMIN,
    });
    await svc.updateDraft({
      tenantId: siteA,
      entryId: entry.id,
      title: 'Hello v2',
      data: { title: 'Hello v2', views: 9 },
      actor: ADMIN,
    });
    const updated = await svc.getById(siteA, entry.id);
    expect(updated!.title).toBe('Hello v2');
    expect(updated!.data).toMatchObject({ views: 9 });

    const versions = await createContentVersionService(client.db).listByEntry(
      entry.id,
    );
    expect(versions.map((v) => v.action)).toEqual(['initial', 'update']);
    expect(versions[1]!.snapshot).toMatchObject({ title: 'Hello v2' });
  });

  it('refuses to edit a published entry', async () => {
    const svc = service();
    const entry = await svc.createDraft({
      tenantId: siteA,
      modelId: modelA,
      title: 'Hello',
      slug: 'hello',
      data: { title: 'Hello' },
      actor: ADMIN,
    });
    await svc.publish(siteA, entry.id, ADMIN);
    await expect(
      svc.updateDraft({
        tenantId: siteA,
        entryId: entry.id,
        title: 'edit after publish',
        actor: ADMIN,
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('cannot edit an entry from another site (404)', async () => {
    const svc = service();
    const entry = await svc.createDraft({
      tenantId: siteA,
      modelId: modelA,
      title: 'Hello',
      slug: 'hello',
      data: { title: 'Hello' },
      actor: ADMIN,
    });
    await expect(
      svc.updateDraft({
        tenantId: siteB,
        entryId: entry.id,
        title: 'hijack',
        actor: ADMIN,
      }),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('submitForReview', () => {
  it('sets review_status pending without publishing, records submit_review', async () => {
    const svc = service();
    const entry = await svc.createDraft({
      tenantId: siteA,
      modelId: modelA,
      title: 'Hello',
      slug: 'hello',
      data: { title: 'Hello' },
      actor: ADMIN,
    });
    const submitted = await svc.submitForReview(siteA, entry.id, ADMIN);
    expect(submitted.reviewStatus).toBe(ReviewStatus.Pending);
    expect(submitted.status).toBe(ContentStatus.Draft);
    expect(submitted.status).not.toBe(ContentStatus.Published);

    const actions = (
      await createContentVersionService(client.db).listByEntry(entry.id)
    ).map((v) => v.action);
    expect(actions).toContain('submit_review');
  });

  it('resets review_status to NotSubmitted when a pending entry is edited', async () => {
    const svc = service();
    const entry = await svc.createDraft({
      tenantId: siteA,
      modelId: modelA,
      title: 'Hello',
      slug: 'hello',
      data: { title: 'Hello' },
      actor: ADMIN,
    });
    const submitted = await svc.submitForReview(siteA, entry.id, ADMIN);
    expect(submitted.reviewStatus).toBe(ReviewStatus.Pending);

    // Editing content under review must pull it back out of the review queue
    // so a reviewer can't approve a silently-changed version.
    const edited = await svc.updateDraft({
      tenantId: siteA,
      entryId: entry.id,
      title: 'Hello (changed)',
      actor: ADMIN,
    });
    expect(edited.reviewStatus).toBe(ReviewStatus.NotSubmitted);
  });
});

describe('publish', () => {
  it('publishes and records publish version with the publisher as actor', async () => {
    const svc = service();
    const publisher = {
      actorType: ActorType.Admin,
      actorId: '22222222-2222-2222-2222-222222222222',
    };
    const entry = await svc.createDraft({
      tenantId: siteA,
      modelId: modelA,
      title: 'Hello',
      slug: 'hello',
      data: { title: 'Hello' },
      actor: ADMIN,
    });
    const published = await svc.publish(siteA, entry.id, publisher);
    expect(published.status).toBe(ContentStatus.Published);
    expect(published.reviewStatus).toBe(ReviewStatus.Approved);
    expect(published.publishedAt).toBeInstanceOf(Date);

    const versions = await createContentVersionService(client.db).listByEntry(
      entry.id,
    );
    const publishVersion = versions.find((v) => v.action === 'publish');
    expect(publishVersion).toBeDefined();
    expect(publishVersion!.actorId).toBe(publisher.actorId);
  });
});

describe('list', () => {
  it('lists only the tenant entries, filterable by model and status', async () => {
    const svc = service();
    const a = await svc.createDraft({
      tenantId: siteA,
      modelId: modelA,
      title: 'A',
      slug: 'a',
      data: { title: 'A' },
      actor: ADMIN,
    });
    await svc.publish(siteA, a.id, ADMIN);
    await svc.createDraft({
      tenantId: siteA,
      modelId: modelA,
      title: 'B',
      slug: 'b',
      data: { title: 'B' },
      actor: ADMIN,
    });

    const all = await svc.list(siteA);
    expect(all.items).toHaveLength(2);
    expect(all.total).toBe(2);
    const published = await svc.list(siteA, {
      status: ContentStatus.Published,
    });
    expect(published.items).toHaveLength(1);
    const otherSite = await svc.list(siteB);
    expect(otherSite.items).toHaveLength(0);
  });
});

describe('soft delete + restore', () => {
  it('tombstones on delete, keeps versions, hides from reads, and restores', async () => {
    const svc = service();
    const versions = createContentVersionService(client.db);
    const entry = await svc.createDraft({
      tenantId: siteA,
      modelId: modelA,
      title: 'Doomed',
      slug: 'doomed',
      data: { title: 'Doomed' },
      actor: ADMIN,
    });

    await svc.deleteEntry(siteA, entry.id, ADMIN);

    // Invisible to normal reads and listings...
    expect(await svc.getById(siteA, entry.id)).toBeUndefined();
    expect((await svc.list(siteA)).items).toHaveLength(0);
    // ...but the version trail survives for recovery.
    expect((await versions.listByEntry(entry.id)).length).toBeGreaterThan(0);
    // It shows up in the trash.
    const trash = await svc.listDeleted(siteA);
    expect(trash.map((e) => e.id)).toContain(entry.id);

    // Restore brings it back to live reads.
    const restored = await svc.restoreEntry(siteA, entry.id, ADMIN);
    expect(restored.deletedAt).toBeNull();
    expect((await svc.getById(siteA, entry.id))?.id).toBe(entry.id);
    expect((await svc.list(siteA)).items).toHaveLength(1);
    expect(await svc.listDeleted(siteA)).toHaveLength(0);
  });

  it('rejects restoring an entry that is not deleted (409)', async () => {
    const svc = service();
    const entry = await svc.createDraft({
      tenantId: siteA,
      modelId: modelA,
      title: 'Live',
      slug: 'live',
      data: { title: 'Live' },
      actor: ADMIN,
    });
    await expect(
      svc.restoreEntry(siteA, entry.id, ADMIN),
    ).rejects.toMatchObject({ status: 409 });
  });
});
