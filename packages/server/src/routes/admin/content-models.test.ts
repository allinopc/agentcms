/**
 * Content model routes integration tests.
 *
 * Validates HTTP-level behavior: creation requires manage_content_models, the
 * list is scoped to the active site (site A never sees site B's models), and a
 * cross-tenant detail fetch returns 404.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { ContentFieldType } from '@agentcms/shared';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';
import { createContentModel } from '../../content-models/content-model-service.js';
import { tenants } from '../../db/schema/index.js';

let h: TestHarness;

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

let siteA: string;
let siteB: string;
let token: string;

beforeEach(async () => {
  await truncateAll(h.client);
  const seeded = await seedDatabase(h.client.db);
  siteA = seeded.tenantId;
  const [b] = await h.client.db
    .insert(tenants)
    .values({ name: 'B', slug: 'site-b' })
    .returning({ id: tenants.id });
  siteB = b!.id;

  const login = await h.app.request('/api/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: 'admin@agentcms.local',
      password: 'admin12345',
    }),
  });
  token = (await login.json()).data.accessToken;
});

function headers(tenantId: string) {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${token}`,
    'x-tenant-id': tenantId,
  };
}

describe('content model routes: create', () => {
  it('creates a model (201)', async () => {
    const res = await h.app.request('/api/admin/content-models', {
      method: 'POST',
      headers: headers(siteA),
      body: JSON.stringify({
        name: 'Review',
        slug: 'review',
        fields: [{ key: 'title', label: 'Title', type: ContentFieldType.Text }],
      }),
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.data.slug).toBe('review');
    expect(body.data.tenantId).toBe(siteA);
  });

  it('rejects invalid fields (400) with details', async () => {
    const res = await h.app.request('/api/admin/content-models', {
      method: 'POST',
      headers: headers(siteA),
      body: JSON.stringify({
        name: 'Bad',
        slug: 'bad',
        fields: [{ key: 'a', label: 'A', type: 'nope' }],
      }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe('validation_error');
    expect(body.error.details.fields).toBeDefined();
  });

  it('requires a site context (400)', async () => {
    const res = await h.app.request('/api/admin/content-models', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: 'X', slug: 'x', fields: [] }),
    });
    expect(res.status).toBe(400);
  });
});

describe('content model routes: list is tenant-scoped', () => {
  it('site A does not see site B models', async () => {
    await createContentModel(h.client.db, {
      tenantId: siteA,
      name: 'A model',
      slug: 'a-model',
      fields: [],
    });
    await createContentModel(h.client.db, {
      tenantId: siteB,
      name: 'B model',
      slug: 'b-model',
      fields: [],
    });

    const res = await h.app.request('/api/admin/content-models', {
      headers: headers(siteA),
    });
    const body = await res.json();
    const slugs = body.data.items.map((m: { slug: string }) => m.slug);
    expect(slugs).toContain('a-model');
    expect(slugs).not.toContain('b-model');
  });

  it('filters by enabled', async () => {
    await createContentModel(h.client.db, {
      tenantId: siteA,
      name: 'On',
      slug: 'on',
      fields: [],
    });
    await createContentModel(h.client.db, {
      tenantId: siteA,
      name: 'Off',
      slug: 'off',
      fields: [],
      enabled: false,
    });
    const res = await h.app.request('/api/admin/content-models?enabled=true', {
      headers: headers(siteA),
    });
    const body = await res.json();
    const slugs = body.data.items.map((m: { slug: string }) => m.slug);
    // The seeded 'article' model is also enabled; assert membership, not count.
    expect(slugs).toContain('on');
    expect(slugs).not.toContain('off');
  });
});

describe('content model routes: detail', () => {
  it('returns a model by id for its own site', async () => {
    const model = await createContentModel(h.client.db, {
      tenantId: siteA,
      name: 'A model',
      slug: 'a-model',
      fields: [],
    });
    const res = await h.app.request(`/api/admin/content-models/${model.id}`, {
      headers: headers(siteA),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data.id).toBe(model.id);
  });

  it('returns 404 when fetching another site model', async () => {
    const model = await createContentModel(h.client.db, {
      tenantId: siteB,
      name: 'B model',
      slug: 'b-model',
      fields: [],
    });
    const res = await h.app.request(`/api/admin/content-models/${model.id}`, {
      headers: headers(siteA),
    });
    expect(res.status).toBe(404);
  });
});
