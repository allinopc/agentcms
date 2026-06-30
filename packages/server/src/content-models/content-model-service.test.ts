/**
 * Content model service unit/integration tests (against the test database).
 *
 * Covers tenant-scoped slug uniqueness (dup within a site fails, same slug on a
 * different site succeeds), field validation wiring, relation-target existence,
 * and tenant-scoped get.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { ContentFieldType } from '@agentcms/shared';
import { createTestDbClient, truncateAll } from '../db/test-utils/index.js';
import type { DbClient } from '../db/client.js';
import {
  createContentModel,
  listContentModels,
  getContentModelById,
} from './content-model-service.js';
import { tenants } from '../db/schema/index.js';

let client: DbClient;
let siteA: string;
let siteB: string;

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
});

describe('content model service: create', () => {
  it('creates a model with valid fields', async () => {
    const model = await createContentModel(client.db, {
      tenantId: siteA,
      name: 'Article',
      slug: 'article',
      fields: [{ key: 'title', label: 'Title', type: ContentFieldType.Text }],
    });
    expect(model.slug).toBe('article');
    expect(model.enabled).toBe(true);
    expect(model.fields).toHaveLength(1);
  });

  it('rejects a duplicate slug within the same site (409)', async () => {
    await createContentModel(client.db, {
      tenantId: siteA,
      name: 'Article',
      slug: 'article',
      fields: [],
    });
    await expect(
      createContentModel(client.db, {
        tenantId: siteA,
        name: 'Article 2',
        slug: 'article',
        fields: [],
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('allows the same slug on a different site', async () => {
    await createContentModel(client.db, {
      tenantId: siteA,
      name: 'Article',
      slug: 'article',
      fields: [],
    });
    const b = await createContentModel(client.db, {
      tenantId: siteB,
      name: 'Article',
      slug: 'article',
      fields: [],
    });
    expect(b.tenantId).toBe(siteB);
  });

  it('rejects an unknown field type (400)', async () => {
    await expect(
      createContentModel(client.db, {
        tenantId: siteA,
        name: 'X',
        slug: 'x',
        fields: [{ key: 'a', label: 'A', type: 'geo' }],
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects a relation field whose target does not exist (400)', async () => {
    await expect(
      createContentModel(client.db, {
        tenantId: siteA,
        name: 'X',
        slug: 'x',
        fields: [
          {
            key: 'author',
            label: 'Author',
            type: ContentFieldType.Relation,
            targetModelId: '00000000-0000-0000-0000-000000000000',
          },
        ],
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('accepts a relation field pointing at a model in the same site', async () => {
    const author = await createContentModel(client.db, {
      tenantId: siteA,
      name: 'Author',
      slug: 'author',
      fields: [],
    });
    const article = await createContentModel(client.db, {
      tenantId: siteA,
      name: 'Article',
      slug: 'article',
      fields: [
        {
          key: 'author',
          label: 'Author',
          type: ContentFieldType.Relation,
          targetModelId: author.id,
        },
      ],
    });
    expect(article.fields[0]!.targetModelId).toBe(author.id);
  });

  it('rejects a relation target that exists only on another site (400)', async () => {
    const onB = await createContentModel(client.db, {
      tenantId: siteB,
      name: 'Author',
      slug: 'author',
      fields: [],
    });
    await expect(
      createContentModel(client.db, {
        tenantId: siteA,
        name: 'Article',
        slug: 'article',
        fields: [
          {
            key: 'author',
            label: 'Author',
            type: ContentFieldType.Relation,
            targetModelId: onB.id,
          },
        ],
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe('content model service: list + get', () => {
  it('lists only the tenant own models, filterable by enabled', async () => {
    await createContentModel(client.db, {
      tenantId: siteA,
      name: 'A1',
      slug: 'a1',
      fields: [],
    });
    await createContentModel(client.db, {
      tenantId: siteA,
      name: 'A2',
      slug: 'a2',
      fields: [],
      enabled: false,
    });
    await createContentModel(client.db, {
      tenantId: siteB,
      name: 'B1',
      slug: 'b1',
      fields: [],
    });

    const all = await listContentModels(client.db, siteA);
    expect(all).toHaveLength(2);
    const enabledOnly = await listContentModels(client.db, siteA, {
      enabled: true,
    });
    expect(enabledOnly).toHaveLength(1);
    expect(enabledOnly[0]!.slug).toBe('a1');
  });

  it('get is tenant-scoped: another site cannot fetch the model', async () => {
    const model = await createContentModel(client.db, {
      tenantId: siteA,
      name: 'A1',
      slug: 'a1',
      fields: [],
    });
    expect(await getContentModelById(client.db, siteA, model.id)).toBeDefined();
    expect(
      await getContentModelById(client.db, siteB, model.id),
    ).toBeUndefined();
  });
});
