/**
 * Public content route test.
 *
 * Verifies GET /api/public/content?site=&category= returns only published
 * content for the named site, requires the site parameter, and 404s an unknown
 * site.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { ContentFieldType, ActorType } from '@agentcms/shared';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';
import { createContentModel } from '../../content-models/content-model-service.js';
import { createContentEntryService } from '../../content-entries/content-entry-service.js';
import { createCategory } from '../../categories/category-service.js';
import { setEntryCategories } from '../../content-taxonomy/content-taxonomy-service.js';

let h: TestHarness;
let tenantId: string;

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
});

describe('public content route', () => {
  it('returns published content filtered by category for the site', async () => {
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
    const svc = createContentEntryService(h.client.db);
    const actor = { actorType: ActorType.Admin, actorId: null };
    const cat = await createCategory(h.client.db, {
      tenantId,
      name: 'News',
      slug: 'news',
    });
    const entry = await svc.createDraft({
      tenantId,
      modelId: model.id,
      title: 'Live',
      slug: 'live',
      data: { title: 'Live' },
      actor,
    });
    await setEntryCategories(h.client.db, tenantId, entry.id, [cat.id]);
    await svc.publish(tenantId, entry.id, actor);

    const res = await h.app.request(
      '/api/public/content?site=default&category=news',
    );
    expect(res.status).toBe(200);
    const items = (await res.json()).data.items;
    expect(items).toHaveLength(1);
    expect(items[0].slug).toBe('live');
    // Public payload must not leak internal status fields.
    expect(items[0].status).toBeUndefined();
  });

  it('requires the site query parameter (400)', async () => {
    const res = await h.app.request('/api/public/content');
    expect(res.status).toBe(400);
  });

  it('404s an unknown site', async () => {
    const res = await h.app.request('/api/public/content?site=ghost');
    expect(res.status).toBe(404);
  });

  it('clamps the public list to the requested page size', async () => {
    const model = await createContentModel(h.client.db, {
      tenantId,
      name: 'Note',
      slug: 'note',
      fields: [
        { key: 'title', label: 'Title', type: ContentFieldType.Text, required: true },
      ],
    });
    const svc = createContentEntryService(h.client.db);
    const actor = { actorType: ActorType.Admin, actorId: null };
    for (let i = 0; i < 3; i++) {
      const e = await svc.createDraft({
        tenantId,
        modelId: model.id,
        title: `N${i}`,
        slug: `n-${i}`,
        data: { title: `N${i}` },
        actor,
      });
      await svc.publish(tenantId, e.id, actor);
    }

    const res = await h.app.request(
      '/api/public/content?site=default&model=note&pageSize=2',
    );
    expect(res.status).toBe(200);
    const items = (await res.json()).data.items;
    expect(items.length).toBe(2);
  });

  it('falls back to the site default locale when the requested locale is missing', async () => {
    const model = await createContentModel(h.client.db, {
      tenantId,
      name: 'Page',
      slug: 'page',
      fields: [
        { key: 'title', label: 'Title', type: ContentFieldType.Text, required: true },
      ],
    });
    const svc = createContentEntryService(h.client.db);
    const actor = { actorType: ActorType.Admin, actorId: null };
    // Only an English version exists (the seeded site's default locale).
    const en = await svc.createDraft({
      tenantId,
      modelId: model.id,
      title: 'About',
      slug: 'about',
      data: { title: 'About' },
      locale: 'en',
      actor,
    });
    await svc.publish(tenantId, en.id, actor);

    // Requesting a locale with no translation degrades to the default instead
    // of 404ing.
    const res = await h.app.request(
      '/api/public/content/page/about?site=default&locale=fr',
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.locale).toBe('en');

    // A truly unknown slug still 404s (fallback is per-locale, not a wildcard).
    const missing = await h.app.request(
      '/api/public/content/page/nope?site=default&locale=fr',
    );
    expect(missing.status).toBe(404);
  });
});
