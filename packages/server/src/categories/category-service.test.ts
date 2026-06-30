/**
 * Category + tag service tests (against the test database).
 *
 * Covers per-tenant slug uniqueness, parent/child hierarchy, and cross-tenant
 * invisibility.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createTestDbClient, truncateAll } from '../db/test-utils/index.js';
import type { DbClient } from '../db/client.js';
import {
  createCategory,
  listCategories,
  updateCategory,
  deleteCategory,
  getCategoryById,
} from './category-service.js';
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

describe('category service', () => {
  it('creates and lists a category', async () => {
    const cat = await createCategory(client.db, {
      tenantId: siteA,
      name: 'News',
      slug: 'news',
    });
    expect(cat.tenantId).toBe(siteA);
    const list = await listCategories(client.db, siteA);
    expect(list).toHaveLength(1);
  });

  it('rejects a duplicate slug within the same site (409)', async () => {
    await createCategory(client.db, {
      tenantId: siteA,
      name: 'News',
      slug: 'news',
    });
    await expect(
      createCategory(client.db, {
        tenantId: siteA,
        name: 'News2',
        slug: 'news',
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('allows the same slug across different sites', async () => {
    await createCategory(client.db, {
      tenantId: siteA,
      name: 'News',
      slug: 'news',
    });
    const b = await createCategory(client.db, {
      tenantId: siteB,
      name: 'News',
      slug: 'news',
    });
    expect(b.tenantId).toBe(siteB);
  });

  it('supports parent/child hierarchy', async () => {
    const parent = await createCategory(client.db, {
      tenantId: siteA,
      name: 'Tech',
      slug: 'tech',
    });
    const child = await createCategory(client.db, {
      tenantId: siteA,
      name: 'AI',
      slug: 'ai',
      parentId: parent.id,
    });
    expect(child.parentId).toBe(parent.id);
  });

  it('rejects a parent from another site', async () => {
    const parent = await createCategory(client.db, {
      tenantId: siteB,
      name: 'Tech',
      slug: 'tech',
    });
    await expect(
      createCategory(client.db, {
        tenantId: siteA,
        name: 'AI',
        slug: 'ai',
        parentId: parent.id,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('does not see another site category (cross-tenant)', async () => {
    const cat = await createCategory(client.db, {
      tenantId: siteB,
      name: 'News',
      slug: 'news',
    });
    const seen = await getCategoryById(client.db, siteA, cat.id);
    expect(seen).toBeUndefined();
  });

  it('updates and deletes a category', async () => {
    const cat = await createCategory(client.db, {
      tenantId: siteA,
      name: 'News',
      slug: 'news',
    });
    const updated = await updateCategory(client.db, siteA, cat.id, {
      name: 'Headlines',
    });
    expect(updated.name).toBe('Headlines');
    await deleteCategory(client.db, siteA, cat.id);
    expect(await getCategoryById(client.db, siteA, cat.id)).toBeUndefined();
  });
});
