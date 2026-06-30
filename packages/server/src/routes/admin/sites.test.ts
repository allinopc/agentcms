/**
 * Site service + routes integration tests.
 *
 * Covers creation (success / duplicate slug / missing name), permission-scoped
 * listing (a site admin sees only authorized sites), and the switch endpoint
 * (cannot switch to an unauthorized site).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { AdminRole } from '@agentcms/shared';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import { hashPassword } from '../../auth/password.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';
import { createSite } from '../../sites/site-service.js';
import {
  tenants,
  adminUsers,
  adminUserRoles,
  adminUserSites,
  roles,
  contentModels,
  contentEntries,
} from '../../db/schema/index.js';

let h: TestHarness;

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

let homeTenant: string;

beforeEach(async () => {
  await truncateAll(h.client);
  const seeded = await seedDatabase(h.client.db);
  homeTenant = seeded.tenantId;
});

function superAdminToken() {
  return h.app
    .request('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@agentcms.local',
        password: 'admin12345',
      }),
    })
    .then((r) => r.json())
    .then((b) => b.data.accessToken as string);
}

describe('site service: create', () => {
  it('creates a site', async () => {
    const site = await createSite(h.client.db, {
      name: 'Blog',
      slug: 'blog',
    });
    expect(site.slug).toBe('blog');
    expect(site.status).toBe('active');
    expect(site.defaultLocale).toBe('en');
  });

  it('rejects a duplicate slug with a conflict', async () => {
    await createSite(h.client.db, { name: 'A', slug: 'dup' });
    await expect(
      createSite(h.client.db, { name: 'B', slug: 'dup' }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('rejects a missing name', async () => {
    await expect(
      createSite(h.client.db, { name: '', slug: 'x' }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects an invalid slug format', async () => {
    await expect(
      createSite(h.client.db, { name: 'X', slug: 'Bad Slug!' }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe('site routes: create (POST /)', () => {
  it('super admin creates a site (201)', async () => {
    const token = await superAdminToken();
    const res = await h.app.request('/api/admin/sites', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: 'Shop', slug: 'shop' }),
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.data.slug).toBe('shop');
  });

  it('seeds an example model + starter draft for the new site', async () => {
    const token = await superAdminToken();
    const res = await h.app.request('/api/admin/sites', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: 'Fresh', slug: 'fresh-site' }),
    });
    expect(res.status).toBe(201);
    const newTenantId = (await res.json()).data.id;

    const models = await h.client.db
      .select()
      .from(contentModels)
      .where(eq(contentModels.tenantId, newTenantId));
    expect(models).toHaveLength(1);
    expect(models[0]!.slug).toBe('article');

    const drafts = await h.client.db
      .select()
      .from(contentEntries)
      .where(eq(contentEntries.tenantId, newTenantId));
    expect(drafts).toHaveLength(1);
    expect(drafts[0]!.status).toBe('draft');
    expect(drafts[0]!.modelId).toBe(models[0]!.id);
  });

  it('duplicate slug returns 409', async () => {
    const token = await superAdminToken();
    const make = () =>
      h.app.request('/api/admin/sites', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name: 'Dup', slug: 'dupe' }),
      });
    expect((await make()).status).toBe(201);
    expect((await make()).status).toBe(409);
  });
});

describe('site routes: permission-scoped listing', () => {
  async function makeSiteAdmin(tenantId: string): Promise<string> {
    const [user] = await h.client.db
      .insert(adminUsers)
      .values({
        tenantId,
        email: 'sa@site.local',
        passwordHash: await hashPassword('sa12345678'),
        displayName: 'SA',
        status: 'active',
      })
      .returning({ id: adminUsers.id });
    const [role] = await h.client.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, AdminRole.SiteAdmin));
    await h.client.db
      .insert(adminUserRoles)
      .values({ adminUserId: user!.id, roleId: role!.id });
    await h.client.db
      .insert(adminUserSites)
      .values({ adminUserId: user!.id, tenantId });
    const res = await h.app.request('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'sa@site.local', password: 'sa12345678' }),
    });
    return (await res.json()).data.accessToken;
  }

  it('site admin sees only authorized sites; super admin sees all', async () => {
    // Create a second site the site admin has no access to.
    const [other] = await h.client.db
      .insert(tenants)
      .values({ name: 'Other', slug: 'other' })
      .returning({ id: tenants.id });

    const saToken = await makeSiteAdmin(homeTenant);
    const saRes = await h.app.request('/api/admin/sites', {
      headers: { authorization: `Bearer ${saToken}` },
    });
    const saBody = await saRes.json();
    const saIds = saBody.data.items.map((s: { id: string }) => s.id);
    expect(saIds).toContain(homeTenant);
    expect(saIds).not.toContain(other!.id);

    const superToken = await superAdminToken();
    const superRes = await h.app.request('/api/admin/sites', {
      headers: { authorization: `Bearer ${superToken}` },
    });
    const superIds = (await superRes.json()).data.items.map(
      (s: { id: string }) => s.id,
    );
    expect(superIds).toContain(homeTenant);
    expect(superIds).toContain(other!.id);
  });
});

describe('site routes: switch (POST /switch)', () => {
  it('rejects switching to an unauthorized site (403)', async () => {
    const [other] = await h.client.db
      .insert(tenants)
      .values({ name: 'Other', slug: 'other2' })
      .returning({ id: tenants.id });

    // Reuse the site-admin helper logic inline.
    const [user] = await h.client.db
      .insert(adminUsers)
      .values({
        tenantId: homeTenant,
        email: 'sw@site.local',
        passwordHash: await hashPassword('sw12345678'),
        displayName: 'SW',
        status: 'active',
      })
      .returning({ id: adminUsers.id });
    const [role] = await h.client.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, AdminRole.SiteAdmin));
    await h.client.db
      .insert(adminUserRoles)
      .values({ adminUserId: user!.id, roleId: role!.id });
    await h.client.db
      .insert(adminUserSites)
      .values({ adminUserId: user!.id, tenantId: homeTenant });

    const login = await h.app.request('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'sw@site.local', password: 'sw12345678' }),
    });
    const token = (await login.json()).data.accessToken;

    const res = await h.app.request('/api/admin/sites/switch', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ tenantId: other!.id }),
    });
    expect(res.status).toBe(403);
  });

  it('allows switching to an authorized site', async () => {
    const token = await superAdminToken();
    const res = await h.app.request('/api/admin/sites/switch', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ tenantId: homeTenant }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.activeSite.id).toBe(homeTenant);
  });
});

describe('site routes: update (PATCH /:id)', () => {
  it('updates general settings', async () => {
    const token = await superAdminToken();
    const res = await h.app.request(`/api/admin/sites/${homeTenant}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        name: 'Renamed',
        domain: 'example.com',
        defaultLocale: 'zh-CN',
        timezone: 'Asia/Shanghai',
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.name).toBe('Renamed');
    expect(body.data.domain).toBe('example.com');
    expect(body.data.defaultLocale).toBe('zh-CN');
    expect(body.data.timezone).toBe('Asia/Shanghai');
  });

  it('empty domain clears it to null', async () => {
    const token = await superAdminToken();
    await h.app.request(`/api/admin/sites/${homeTenant}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ domain: 'example.com' }),
    });
    const res = await h.app.request(`/api/admin/sites/${homeTenant}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ domain: '' }),
    });
    expect(res.status).toBe(200);
    expect((await res.json()).data.domain).toBeNull();
  });

  it('rejects updating a site the admin cannot access (403)', async () => {
    const [other] = await h.client.db
      .insert(tenants)
      .values({ name: 'Other', slug: 'other-update' })
      .returning({ id: tenants.id });

    // A fresh site-scoped admin with access only to homeTenant.
    const [user] = await h.client.db
      .insert(adminUsers)
      .values({
        tenantId: homeTenant,
        email: 'sa-update@site.local',
        passwordHash: await hashPassword('sa12345678'),
        displayName: 'SA',
        status: 'active',
      })
      .returning({ id: adminUsers.id });
    const [siteAdminRole] = await h.client.db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.key, AdminRole.SiteAdmin));
    await h.client.db
      .insert(adminUserRoles)
      .values({ adminUserId: user!.id, roleId: siteAdminRole!.id });
    await h.client.db
      .insert(adminUserSites)
      .values({ adminUserId: user!.id, tenantId: homeTenant });

    const token = await h.app
      .request('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'sa-update@site.local',
          password: 'sa12345678',
        }),
      })
      .then((r) => r.json())
      .then((b) => b.data.accessToken as string);

    const res = await h.app.request(`/api/admin/sites/${other!.id}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: 'Hijack' }),
    });
    expect(res.status).toBe(403);
  });
});

describe('site routes: per-site SMTP (GET/PUT /:id/smtp, POST /:id/smtp/test)', () => {
  it('returns an unconfigured view for a site with no SMTP', async () => {
    const token = await superAdminToken();
    const res = await h.app.request(`/api/admin/sites/${homeTenant}/smtp`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.configured).toBe(false);
    expect(body.data).toHaveProperty('port');
    // No secret material in the view.
    expect(JSON.stringify(body.data)).not.toContain('password');
  });

  it('rejects a test send with an invalid recipient (400)', async () => {
    const token = await superAdminToken();
    const res = await h.app.request(
      `/api/admin/sites/${homeTenant}/smtp/test`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ to: 'not-an-email' }),
      },
    );
    expect(res.status).toBe(400);
  });

  it('refuses a test send when per-site SMTP is not configured (422)', async () => {
    const token = await superAdminToken();
    const res = await h.app.request(
      `/api/admin/sites/${homeTenant}/smtp/test`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ to: 'someone@example.com' }),
      },
    );
    expect(res.status).toBe(422);
  });

  it('upserts SMTP config and reflects it in the view (secret-free)', async () => {
    const token = await superAdminToken();
    const put = await h.app.request(`/api/admin/sites/${homeTenant}/smtp`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        host: 'smtp.example.com',
        port: 587,
        username: 'mailer@example.com',
        password: 'SECRET_SMTP_PW',
        fromAddress: 'AgentCMS <no-reply@example.com>',
        enabled: true,
      }),
    });
    expect(put.status).toBe(200);
    const body = await put.json();
    expect(body.data.configured).toBe(true);
    expect(body.data.enabled).toBe(true);
    expect(body.data.hasPassword).toBe(true);
    expect(body.data.host).toBe('smtp.example.com');
    // The password never round-trips to the client.
    expect(JSON.stringify(body.data)).not.toContain('SECRET_SMTP_PW');
  });
});
