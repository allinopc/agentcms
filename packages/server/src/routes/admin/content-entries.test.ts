/**
 * Content entry routes integration tests.
 *
 * Validates the HTTP lifecycle and — critically — permission gating:
 *  - an author (create/edit/submit but NOT publish) can create + submit, but a
 *    publish attempt is 403;
 *  - an editor (has publish_content) can publish.
 * Also checks tenant scoping and the operation-log trail (Task 8.3).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { ContentFieldType, AdminRole } from '@agentcms/shared';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';
import { hashPassword } from '../../auth/password.js';
import { createContentModel } from '../../content-models/content-model-service.js';
import { createContentEntryService } from '../../content-entries/content-entry-service.js';
import { createOperationLogService } from '../../operation-logs/operation-log-service.js';
import {
  adminUsers,
  adminUserRoles,
  adminUserSites,
  roles,
  contentEntries,
} from '../../db/schema/index.js';
import { eq, and } from 'drizzle-orm';

let h: TestHarness;
let tenantId: string;
let modelId: string;

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

/** Creates a site-scoped admin user with one preset role and site access. */
async function createUserWithRole(
  email: string,
  roleKey: string,
): Promise<void> {
  const [role] = await h.client.db
    .select({ id: roles.id })
    .from(roles)
    .where(and(eq(roles.key, roleKey)))
    .limit(1);
  const [user] = await h.client.db
    .insert(adminUsers)
    .values({
      tenantId,
      email,
      passwordHash: await hashPassword('passw0rd123'),
      displayName: email,
    })
    .returning({ id: adminUsers.id });
  await h.client.db
    .insert(adminUserRoles)
    .values({ adminUserId: user!.id, roleId: role!.id });
  await h.client.db
    .insert(adminUserSites)
    .values({ adminUserId: user!.id, tenantId });
}

async function login(email: string, password: string): Promise<string> {
  const res = await h.app.request('/api/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return (await res.json()).data.accessToken;
}

function headers(token: string) {
  return {
    'content-type': 'application/json',
    authorization: `Bearer ${token}`,
    'x-tenant-id': tenantId,
  };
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
  await createUserWithRole('author@test.local', AdminRole.Author);
  await createUserWithRole('editor@test.local', AdminRole.Editor);
});

async function createDraftAs(token: string) {
  const res = await h.app.request('/api/admin/content-entries', {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({
      modelId,
      title: 'Draft',
      slug: 'draft',
      data: { title: 'Draft' },
    }),
  });
  return res;
}

describe('content entry routes: author lifecycle', () => {
  it('author can create, then submit for review', async () => {
    const token = await login('author@test.local', 'passw0rd123');
    const created = await createDraftAs(token);
    expect(created.status).toBe(201);
    const entry = (await created.json()).data;
    expect(entry.status).toBe('draft');
    expect(entry.reviewStatus).toBe('not_submitted');

    const submit = await h.app.request(
      `/api/admin/content-entries/${entry.id}/submit`,
      { method: 'POST', headers: headers(token) },
    );
    expect(submit.status).toBe(200);
    expect((await submit.json()).data.reviewStatus).toBe('pending');
  });

  it('author is forbidden from publishing (403)', async () => {
    const token = await login('author@test.local', 'passw0rd123');
    const entry = (await (await createDraftAs(token)).json()).data;
    const publish = await h.app.request(
      `/api/admin/content-entries/${entry.id}/publish`,
      { method: 'POST', headers: headers(token) },
    );
    expect(publish.status).toBe(403);
    // Still not published.
    const after = await h.app.request(
      `/api/admin/content-entries/${entry.id}`,
      { headers: headers(token) },
    );
    expect((await after.json()).data.status).toBe('draft');
  });
});

describe('content entry routes: editor can publish', () => {
  it('editor publishes an entry (200, status published)', async () => {
    const editorToken = await login('editor@test.local', 'passw0rd123');
    const entry = (await (await createDraftAs(editorToken)).json()).data;
    const publish = await h.app.request(
      `/api/admin/content-entries/${entry.id}/publish`,
      { method: 'POST', headers: headers(editorToken) },
    );
    expect(publish.status).toBe(200);
    const body = (await publish.json()).data;
    expect(body.status).toBe('published');
    expect(body.reviewStatus).toBe('approved');
    expect(body.publishedAt).not.toBeNull();
  });
});

describe('content entry routes: validation + scope', () => {
  it('rejects invalid data (400)', async () => {
    const token = await login('editor@test.local', 'passw0rd123');
    const res = await h.app.request('/api/admin/content-entries', {
      method: 'POST',
      headers: headers(token),
      body: JSON.stringify({ modelId, title: 'x', slug: 'x', data: {} }),
    });
    expect(res.status).toBe(400);
  });

  it('records the operation-log trail for the full lifecycle', async () => {
    const token = await login('editor@test.local', 'passw0rd123');
    const entry = (await (await createDraftAs(token)).json()).data;
    await h.app.request(`/api/admin/content-entries/${entry.id}`, {
      method: 'PATCH',
      headers: headers(token),
      body: JSON.stringify({ title: 'Draft v2' }),
    });
    await h.app.request(`/api/admin/content-entries/${entry.id}/submit`, {
      method: 'POST',
      headers: headers(token),
    });
    await h.app.request(`/api/admin/content-entries/${entry.id}/publish`, {
      method: 'POST',
      headers: headers(token),
    });

    const logs = await createOperationLogService(h.client.db).listByResource(
      tenantId,
      'content_entry',
      entry.id,
    );
    const actions = logs.map((l) => l.action).sort();
    expect(actions).toEqual(
      [
        'content.create_draft',
        'content.publish',
        'content.submit_review',
        'content.update_draft',
      ].sort(),
    );
  });
});

describe('content entry routes: version history', () => {
  it('exposes the version trail at /:id/versions', async () => {
    const token = await login('editor@test.local', 'passw0rd123');
    const entry = (await (await createDraftAs(token)).json()).data;
    await h.app.request(`/api/admin/content-entries/${entry.id}/submit`, {
      method: 'POST',
      headers: headers(token),
    });
    const res = await h.app.request(
      `/api/admin/content-entries/${entry.id}/versions`,
      { headers: headers(token) },
    );
    expect(res.status).toBe(200);
    const actions = (await res.json()).data.items.map(
      (v: { action: string }) => v.action,
    );
    expect(actions).toContain('initial');
    expect(actions).toContain('submit_review');
  });
});

describe('content entry routes: scheduled publish', () => {
  it('schedules a draft and exposes scheduledAt', async () => {
    const token = await login('editor@test.local', 'passw0rd123');
    const entry = (await (await createDraftAs(token)).json()).data;
    const when = new Date(Date.now() + 60_000).toISOString();
    const res = await h.app.request(
      `/api/admin/content-entries/${entry.id}/schedule`,
      { method: 'POST', headers: headers(token), body: JSON.stringify({ scheduledAt: when }) },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()).data;
    expect(body.scheduledAt).not.toBeNull();
    expect(body.status).toBe('draft');
  });

  it('rejects a past scheduledAt (400)', async () => {
    const token = await login('editor@test.local', 'passw0rd123');
    const entry = (await (await createDraftAs(token)).json()).data;
    const past = new Date(Date.now() - 60_000).toISOString();
    const res = await h.app.request(
      `/api/admin/content-entries/${entry.id}/schedule`,
      { method: 'POST', headers: headers(token), body: JSON.stringify({ scheduledAt: past }) },
    );
    expect(res.status).toBe(400);
  });

  it('editing a scheduled draft clears its pending schedule', async () => {
    const token = await login('editor@test.local', 'passw0rd123');
    const entry = (await (await createDraftAs(token)).json()).data;
    const when = new Date(Date.now() + 60_000).toISOString();
    await h.app.request(`/api/admin/content-entries/${entry.id}/schedule`, {
      method: 'POST',
      headers: headers(token),
      body: JSON.stringify({ scheduledAt: when }),
    });
    // Edit the draft — the schedule should be cancelled.
    const edited = await h.app.request(
      `/api/admin/content-entries/${entry.id}`,
      {
        method: 'PATCH',
        headers: headers(token),
        body: JSON.stringify({ title: 'Edited title' }),
      },
    );
    expect(edited.status).toBe(200);
    expect((await edited.json()).data.scheduledAt).toBeNull();
  });

  it('author cannot schedule (403)', async () => {
    const editorToken = await login('editor@test.local', 'passw0rd123');
    const entry = (await (await createDraftAs(editorToken)).json()).data;
    const authorToken = await login('author@test.local', 'passw0rd123');
    const when = new Date(Date.now() + 60_000).toISOString();
    const res = await h.app.request(
      `/api/admin/content-entries/${entry.id}/schedule`,
      { method: 'POST', headers: headers(authorToken), body: JSON.stringify({ scheduledAt: when }) },
    );
    expect(res.status).toBe(403);
  });

  it('rejects an invalid scheduledAt (400)', async () => {
    const token = await login('editor@test.local', 'passw0rd123');
    const entry = (await (await createDraftAs(token)).json()).data;
    const res = await h.app.request(
      `/api/admin/content-entries/${entry.id}/schedule`,
      { method: 'POST', headers: headers(token), body: JSON.stringify({ scheduledAt: 'not-a-date' }) },
    );
    expect(res.status).toBe(400);
  });

  it('cancel-schedule clears scheduledAt', async () => {
    const token = await login('editor@test.local', 'passw0rd123');
    const entry = (await (await createDraftAs(token)).json()).data;
    const when = new Date(Date.now() + 60_000).toISOString();
    await h.app.request(`/api/admin/content-entries/${entry.id}/schedule`, {
      method: 'POST',
      headers: headers(token),
      body: JSON.stringify({ scheduledAt: when }),
    });
    const res = await h.app.request(
      `/api/admin/content-entries/${entry.id}/cancel-schedule`,
      { method: 'POST', headers: headers(token) },
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data.scheduledAt).toBeNull();
  });

  it('publishDueEntries publishes a draft whose time has passed', async () => {
    const token = await login('editor@test.local', 'passw0rd123');
    const entry = (await (await createDraftAs(token)).json()).data;
    // Simulate a schedule whose time has since arrived by writing a past
    // scheduledAt directly (the API itself rejects past timestamps), then run
    // the poller.
    const past = new Date(Date.now() - 1000);
    await h.client.db
      .update(contentEntries)
      .set({ scheduledAt: past })
      .where(eq(contentEntries.id, entry.id));
    const service = createContentEntryService(h.client.db);
    const published = await service.publishDueEntries(new Date());
    expect(published).toContain(entry.id);
    const after = (
      await (
        await h.app.request(`/api/admin/content-entries/${entry.id}`, {
          headers: headers(token),
        })
      ).json()
    ).data;
    expect(after.status).toBe('published');
    expect(after.scheduledAt).toBeNull();
  });
});
