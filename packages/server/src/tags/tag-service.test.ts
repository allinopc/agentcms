/**
 * Tag service tests (against the test database).
 *
 * Covers per-tenant slug uniqueness and cross-tenant invisibility.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createTestDbClient, truncateAll } from '../db/test-utils/index.js';
import type { DbClient } from '../db/client.js';
import { createTag, listTags, deleteTag, getTagById } from './tag-service.js';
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

describe('tag service', () => {
  it('creates and lists a tag', async () => {
    await createTag(client.db, { tenantId: siteA, name: 'Hot', slug: 'hot' });
    const list = await listTags(client.db, siteA);
    expect(list).toHaveLength(1);
    expect(list[0]!.slug).toBe('hot');
  });

  it('rejects a duplicate slug within the same site (409)', async () => {
    await createTag(client.db, { tenantId: siteA, name: 'Hot', slug: 'hot' });
    await expect(
      createTag(client.db, { tenantId: siteA, name: 'Hot2', slug: 'hot' }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('allows the same slug across different sites', async () => {
    await createTag(client.db, { tenantId: siteA, name: 'Hot', slug: 'hot' });
    const b = await createTag(client.db, {
      tenantId: siteB,
      name: 'Hot',
      slug: 'hot',
    });
    expect(b.tenantId).toBe(siteB);
  });

  it('does not see another site tag (cross-tenant)', async () => {
    const tag = await createTag(client.db, {
      tenantId: siteB,
      name: 'Hot',
      slug: 'hot',
    });
    expect(await getTagById(client.db, siteA, tag.id)).toBeUndefined();
  });

  it('deletes a tag', async () => {
    const tag = await createTag(client.db, {
      tenantId: siteA,
      name: 'Hot',
      slug: 'hot',
    });
    await deleteTag(client.db, siteA, tag.id);
    expect(await getTagById(client.db, siteA, tag.id)).toBeUndefined();
  });
});
