/**
 * Tenant isolation integration tests.
 *
 * Runs against the isolated test database. Confirms the core isolation
 * guarantee: data scoped to one tenant is never returned when querying by a
 * different tenant_id, and the same slug can coexist across tenants.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { createTestDbClient, truncateAll } from './test-utils/index.js';
import type { DbClient } from './client.js';
import { tenants, contentModels, contentEntries } from './schema/index.js';

let client: DbClient;

beforeAll(() => {
  client = createTestDbClient();
});

afterAll(async () => {
  await client.close();
});

beforeEach(async () => {
  await truncateAll(client);
});

/** Creates two tenants for isolation scenarios. */
async function twoTenants(): Promise<{ a: string; b: string }> {
  const [a] = await client.db
    .insert(tenants)
    .values({ name: 'Tenant A', slug: 'tenant-a' })
    .returning({ id: tenants.id });
  const [b] = await client.db
    .insert(tenants)
    .values({ name: 'Tenant B', slug: 'tenant-b' })
    .returning({ id: tenants.id });
  return { a: a!.id, b: b!.id };
}

describe('tenant isolation', () => {
  it('allows the same content model slug across different tenants', async () => {
    const { a, b } = await twoTenants();
    await client.db
      .insert(contentModels)
      .values({ tenantId: a, name: 'Article', slug: 'article', fields: [] });
    await client.db
      .insert(contentModels)
      .values({ tenantId: b, name: 'Article', slug: 'article', fields: [] });

    const all = await client.db.select().from(contentModels);
    expect(all).toHaveLength(2);
  });

  it('does not return tenant B models when scoping by tenant A', async () => {
    const { a, b } = await twoTenants();
    await client.db
      .insert(contentModels)
      .values({ tenantId: a, name: 'A Model', slug: 'article', fields: [] });
    await client.db
      .insert(contentModels)
      .values({ tenantId: b, name: 'B Model', slug: 'article', fields: [] });

    const scopedToA = await client.db
      .select()
      .from(contentModels)
      .where(eq(contentModels.tenantId, a));
    expect(scopedToA).toHaveLength(1);
    expect(scopedToA[0]!.name).toBe('A Model');
  });

  it('isolates content entries by tenant_id', async () => {
    const { a, b } = await twoTenants();
    const [modelA] = await client.db
      .insert(contentModels)
      .values({ tenantId: a, name: 'A', slug: 'article', fields: [] })
      .returning({ id: contentModels.id });
    const [modelB] = await client.db
      .insert(contentModels)
      .values({ tenantId: b, name: 'B', slug: 'article', fields: [] })
      .returning({ id: contentModels.id });

    await client.db.insert(contentEntries).values({
      tenantId: a,
      modelId: modelA!.id,
      entryGroupId: crypto.randomUUID(),
      title: 'A post',
      slug: 'post',
      locale: 'en',
    });
    await client.db.insert(contentEntries).values({
      tenantId: b,
      modelId: modelB!.id,
      entryGroupId: crypto.randomUUID(),
      title: 'B post',
      slug: 'post',
      locale: 'en',
    });

    const aEntries = await client.db
      .select()
      .from(contentEntries)
      .where(eq(contentEntries.tenantId, a));
    expect(aEntries).toHaveLength(1);
    expect(aEntries[0]!.title).toBe('A post');

    // Cross-tenant lookup by (tenantId A, entry of B) yields nothing.
    const bEntry = (
      await client.db
        .select()
        .from(contentEntries)
        .where(eq(contentEntries.tenantId, b))
    )[0]!;
    const crossLookup = await client.db
      .select()
      .from(contentEntries)
      .where(
        and(eq(contentEntries.tenantId, a), eq(contentEntries.id, bEntry.id)),
      );
    expect(crossLookup).toHaveLength(0);
  });
});

describe('test database utilities', () => {
  it('truncateAll resets state so reruns are independent', async () => {
    await client.db.insert(tenants).values({ name: 'Temp', slug: 'temp-site' });
    expect(await client.db.select().from(tenants)).toHaveLength(1);

    await truncateAll(client);
    expect(await client.db.select().from(tenants)).toHaveLength(0);
  });
});
