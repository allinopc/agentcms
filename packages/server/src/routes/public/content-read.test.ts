/**
 * Public content read API tests (Task 9.2).
 *
 * Covers:
 *  - list returns only published content (drafts excluded);
 *  - detail by model slug + entry slug + locale;
 *  - access control: public anonymous OK; login-gated denied to anonymous,
 *    allowed to a logged-in user; password-gated needs the right password;
 *  - tenant resolution: two sites with the same content slug return their own
 *    content.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  ContentFieldType,
  ActorType,
  ContentAccessLevel,
} from '@agentcms/shared';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';
import { createContentModel } from '../../content-models/content-model-service.js';
import { createContentEntryService } from '../../content-entries/content-entry-service.js';
import { hashPassword } from '../../auth/password.js';
import { contentEntries, tenants } from '../../db/schema/index.js';
import { eq } from 'drizzle-orm';

let h: TestHarness;
let tenantId: string;
let modelId: string;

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

/** Creates a published entry and returns it; allows overriding access level. */
async function publishEntry(slug: string, accessLevel?: string) {
  const entry = await svc().createDraft({
    tenantId,
    modelId,
    title: slug,
    slug,
    data: { title: slug },
    actor: ACTOR,
  });
  if (accessLevel) {
    await h.client.db
      .update(contentEntries)
      .set({ accessLevel })
      .where(eq(contentEntries.id, entry.id));
  }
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

describe('public content list', () => {
  it('returns only published entries', async () => {
    await publishEntry('live-one');
    // A draft must not appear.
    await svc().createDraft({
      tenantId,
      modelId,
      title: 'draft',
      slug: 'draft-one',
      data: { title: 'draft' },
      actor: ACTOR,
    });
    const res = await h.app.request('/api/public/content?site=default');
    expect(res.status).toBe(200);
    const slugs = (await res.json()).data.items.map(
      (i: { slug: string }) => i.slug,
    );
    expect(slugs).toEqual(['live-one']);
  });

  it('hides login-gated entries from anonymous viewers', async () => {
    await publishEntry('public-one');
    await publishEntry('member-only', ContentAccessLevel.LoginRequired);
    const res = await h.app.request('/api/public/content?site=default');
    const slugs = (await res.json()).data.items.map(
      (i: { slug: string }) => i.slug,
    );
    expect(slugs).toContain('public-one');
    expect(slugs).not.toContain('member-only');
  });
});

describe('public content detail', () => {
  it('reads a public entry anonymously', async () => {
    await publishEntry('hello');
    const res = await h.app.request(
      '/api/public/content/post/hello?site=default',
    );
    expect(res.status).toBe(200);
    const data = (await res.json()).data;
    expect(data.slug).toBe('hello');
    expect(data.data.title).toBe('hello');
  });

  it('404s an unknown entry', async () => {
    const res = await h.app.request(
      '/api/public/content/post/ghost?site=default',
    );
    expect(res.status).toBe(404);
  });

  it('denies a login-gated entry to anonymous (403)', async () => {
    await publishEntry('gated', ContentAccessLevel.LoginRequired);
    const res = await h.app.request(
      '/api/public/content/post/gated?site=default',
    );
    expect(res.status).toBe(403);
  });

  it('allows a login-gated entry to a logged-in user', async () => {
    await publishEntry('gated', ContentAccessLevel.LoginRequired);
    const token = await loginUser();
    const res = await h.app.request(
      '/api/public/content/post/gated?site=default',
      { headers: { authorization: `Bearer ${token}` } },
    );
    expect(res.status).toBe(200);
  });

  it('enforces password-protected entries', async () => {
    const entry = await publishEntry('secret', ContentAccessLevel.Password);
    await h.client.db
      .update(contentEntries)
      .set({ accessPasswordHash: await hashPassword('open-sesame') })
      .where(eq(contentEntries.id, entry.id));

    const denied = await h.app.request(
      '/api/public/content/post/secret?site=default',
    );
    expect(denied.status).toBe(403);

    const ok = await h.app.request(
      '/api/public/content/post/secret?site=default&password=open-sesame',
    );
    expect(ok.status).toBe(200);
  });
});

describe('tenant resolution by site slug', () => {
  it('returns each site its own content for the same slug', async () => {
    // Default site gets an entry with slug "shared".
    await publishEntry('shared');

    // Build a second site with its own model + a published "shared" entry.
    const [siteB] = await h.client.db
      .insert(tenants)
      .values({ name: 'Site B', slug: 'site-b' })
      .returning({ id: tenants.id });
    const modelB = await createContentModel(h.client.db, {
      tenantId: siteB!.id,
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
    const entryB = await svc().createDraft({
      tenantId: siteB!.id,
      modelId: modelB.id,
      title: 'B title',
      slug: 'shared',
      data: { title: 'B title' },
      actor: ACTOR,
    });
    await svc().publish(siteB!.id, entryB.id, ACTOR);

    const a = await h.app.request(
      '/api/public/content/post/shared?site=default',
    );
    const b = await h.app.request(
      '/api/public/content/post/shared?site=site-b',
    );
    expect((await a.json()).data.data.title).toBe('shared');
    expect((await b.json()).data.data.title).toBe('B title');
  });
});
