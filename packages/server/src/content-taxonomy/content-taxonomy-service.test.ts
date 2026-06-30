/**
 * Content taxonomy association + Public API filter tests.
 *
 * Covers associating categories/tags with a content entry and reading them
 * back, removing associations, and the Public API listing published content
 * filtered by category slug (only published content is returned).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { ContentFieldType, ActorType } from '@agentcms/shared';
import { createTestDbClient, truncateAll } from '../db/test-utils/index.js';
import type { DbClient } from '../db/client.js';
import { tenants } from '../db/schema/index.js';
import { createContentModel } from '../content-models/content-model-service.js';
import { createContentEntryService } from '../content-entries/content-entry-service.js';
import { createCategory } from '../categories/category-service.js';
import { createTag } from '../tags/tag-service.js';
import {
  setEntryCategories,
  setEntryTags,
  getEntryCategories,
  getEntryTags,
  listPublishedByTaxonomy,
} from './content-taxonomy-service.js';

let client: DbClient;
let siteA: string;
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
  const [t] = await client.db
    .insert(tenants)
    .values({ name: 'A', slug: 'site-a' })
    .returning({ id: tenants.id });
  siteA = t!.id;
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
    ],
  });
  modelA = model.id;
});

function entryService() {
  return createContentEntryService(client.db);
}

async function makeEntry(slug: string) {
  return entryService().createDraft({
    tenantId: siteA,
    modelId: modelA,
    title: slug,
    slug,
    data: { title: slug },
    actor: ADMIN,
  });
}

describe('content taxonomy associations', () => {
  it('associates and reads back categories and tags', async () => {
    const entry = await makeEntry('post-1');
    const cat = await createCategory(client.db, {
      tenantId: siteA,
      name: 'News',
      slug: 'news',
    });
    const tag = await createTag(client.db, {
      tenantId: siteA,
      name: 'Hot',
      slug: 'hot',
    });

    await setEntryCategories(client.db, siteA, entry.id, [cat.id]);
    await setEntryTags(client.db, siteA, entry.id, [tag.id]);

    const cats = await getEntryCategories(client.db, entry.id);
    const tags = await getEntryTags(client.db, entry.id);
    expect(cats.map((x) => x.slug)).toEqual(['news']);
    expect(tags.map((x) => x.slug)).toEqual(['hot']);
  });

  it('removes associations when set to empty', async () => {
    const entry = await makeEntry('post-1');
    const cat = await createCategory(client.db, {
      tenantId: siteA,
      name: 'News',
      slug: 'news',
    });
    await setEntryCategories(client.db, siteA, entry.id, [cat.id]);
    await setEntryCategories(client.db, siteA, entry.id, []);
    expect(await getEntryCategories(client.db, entry.id)).toHaveLength(0);
  });

  it('rejects associating a category from another site', async () => {
    const [other] = await client.db
      .insert(tenants)
      .values({ name: 'B', slug: 'site-b' })
      .returning({ id: tenants.id });
    const entry = await makeEntry('post-1');
    const foreign = await createCategory(client.db, {
      tenantId: other!.id,
      name: 'X',
      slug: 'x',
    });
    await expect(
      setEntryCategories(client.db, siteA, entry.id, [foreign.id]),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe('Public API filter by taxonomy', () => {
  it('returns only published entries associated with the category', async () => {
    const svc = entryService();
    const cat = await createCategory(client.db, {
      tenantId: siteA,
      name: 'News',
      slug: 'news',
    });

    // Published + in category.
    const published = await makeEntry('published');
    await setEntryCategories(client.db, siteA, published.id, [cat.id]);
    await svc.publish(siteA, published.id, ADMIN);

    // Draft + in category (must be excluded).
    const draft = await makeEntry('draft');
    await setEntryCategories(client.db, siteA, draft.id, [cat.id]);

    // Published but NOT in category (must be excluded).
    const other = await makeEntry('other');
    await svc.publish(siteA, other.id, ADMIN);

    const results = await listPublishedByTaxonomy(client.db, siteA, {
      categorySlug: 'news',
    });
    expect(results.map((r) => r.slug)).toEqual(['published']);
  });

  it('returns [] for an unknown category slug', async () => {
    const results = await listPublishedByTaxonomy(client.db, siteA, {
      categorySlug: 'nope',
    });
    expect(results).toEqual([]);
  });
});
