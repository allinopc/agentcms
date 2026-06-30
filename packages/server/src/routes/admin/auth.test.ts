/**
 * Admin authentication integration tests.
 *
 * Drives the real Hono app against the test database: login, refresh rotation,
 * reuse detection, force logout, and the current-user endpoint.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { UserStatus, AdminRole } from '@agentcms/shared';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import {
  tenants,
  adminUsers,
  adminUserRoles,
  adminUserSites,
} from '../../db/schema/index.js';
import { hashPassword } from '../../auth/password.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';

let h: TestHarness;

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

beforeEach(async () => {
  await truncateAll(h.client);
});

const ADMIN_EMAIL = 'admin@agentcms.local';
const ADMIN_PASSWORD = 'admin12345';

async function seed() {
  return seedDatabase(h.client.db, {
    superAdminEmail: ADMIN_EMAIL,
    superAdminPassword: ADMIN_PASSWORD,
  });
}

function login(email = ADMIN_EMAIL, password = ADMIN_PASSWORD) {
  return h.app.request('/api/admin/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
}

describe('admin auth: login', () => {
  it('succeeds with correct credentials and returns tokens', async () => {
    await seed();
    const res = await login();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(typeof body.data.accessToken).toBe('string');
    expect(typeof body.data.refreshToken).toBe('string');
  });

  it('fails with wrong password (401, generic message)', async () => {
    await seed();
    const res = await login(ADMIN_EMAIL, 'wrong-password');
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('unauthorized');
  });

  it('fails for unknown email with the same error as wrong password', async () => {
    await seed();
    const res = await login('nobody@agentcms.local', 'whatever');
    expect(res.status).toBe(401);
  });

  it('fails for a disabled account', async () => {
    const result = await seed();
    // Disable the admin directly.
    const { adminUsers } = await import('../../db/schema/index.js');
    const { eq } = await import('drizzle-orm');
    await h.client.db
      .update(adminUsers)
      .set({ status: 'disabled' })
      .where(eq(adminUsers.id, result.superAdminId));
    const res = await login();
    expect(res.status).toBe(401);
  });
});

describe('admin auth: refresh rotation + reuse detection', () => {
  it('rotates: old refresh token stops working, new one works', async () => {
    await seed();
    const first = await (await login()).json();
    const oldRefresh = first.data.refreshToken;

    const rotated = await h.app.request('/api/admin/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: oldRefresh }),
    });
    expect(rotated.status).toBe(200);
    const rotatedBody = await rotated.json();
    const newRefresh = rotatedBody.data.refreshToken;
    expect(newRefresh).not.toBe(oldRefresh);

    // Reusing the old (now revoked) token fails.
    const reuse = await h.app.request('/api/admin/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: oldRefresh }),
    });
    expect(reuse.status).toBe(401);

    // And reuse detection revoked the family — the new token is dead too.
    const newAfterReuse = await h.app.request('/api/admin/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: newRefresh }),
    });
    expect(newAfterReuse.status).toBe(401);
  });

  it('rejects a malformed refresh token', async () => {
    await seed();
    const res = await h.app.request('/api/admin/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: 'garbage' }),
    });
    expect(res.status).toBe(401);
  });
});

describe('admin auth: logout (force revoke)', () => {
  it('invalidates all refresh tokens for the user', async () => {
    await seed();
    const body = await (await login()).json();
    const { accessToken, refreshToken } = body.data;

    const logout = await h.app.request('/api/admin/auth/logout', {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(logout.status).toBe(200);

    // The refresh token no longer rotates.
    const res = await h.app.request('/api/admin/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    expect(res.status).toBe(401);
  });
});

describe('admin auth: /me', () => {
  it('requires a token', async () => {
    await seed();
    const res = await h.app.request('/api/admin/auth/me');
    expect(res.status).toBe(401);
  });

  it('returns profile without a password hash', async () => {
    await seed();
    const body = await (await login()).json();
    const res = await h.app.request('/api/admin/auth/me', {
      headers: { authorization: `Bearer ${body.data.accessToken}` },
    });
    expect(res.status).toBe(200);
    const me = await res.json();
    expect(me.data.email).toBe(ADMIN_EMAIL);
    expect(me.data.isPlatformAdmin).toBe(true);
    expect(JSON.stringify(me)).not.toContain('scrypt$');
    expect(me.data).not.toHaveProperty('passwordHash');
  });

  it('returns accessibleSites as Site objects, not bare ids', async () => {
    // Wire-contract guard: the client types accessibleSites as Site[] and reads
    // `.id` off each element. A platform admin sees every site.
    await seed();
    const body = await (await login()).json();
    const res = await h.app.request('/api/admin/auth/me', {
      headers: { authorization: `Bearer ${body.data.accessToken}` },
    });
    const me = await res.json();
    expect(Array.isArray(me.data.accessibleSites)).toBe(true);
    expect(me.data.accessibleSites.length).toBeGreaterThan(0);
    const site = me.data.accessibleSites[0];
    expect(typeof site).toBe('object');
    expect(site).toMatchObject({
      id: expect.any(String),
      name: expect.any(String),
      slug: expect.any(String),
    });
    expect(site).toHaveProperty('status');
    expect(site).toHaveProperty('defaultLocale');
  });

  it('scopes accessibleSites to a site-scoped admin grants', async () => {
    const seeded = await seed();
    // A second site the scoped admin is NOT granted.
    const [otherSite] = await h.client.db
      .insert(tenants)
      .values({ name: 'Other', slug: 'other' })
      .returning({ id: tenants.id });

    // Site-scoped admin: home tenant = seeded default site, granted only that.
    const [scoped] = await h.client.db
      .insert(adminUsers)
      .values({
        tenantId: seeded.tenantId,
        email: 'scoped@agentcms.local',
        passwordHash: await hashPassword(ADMIN_PASSWORD),
        displayName: 'Scoped Admin',
        status: UserStatus.Active,
      })
      .returning({ id: adminUsers.id });
    await h.client.db.insert(adminUserRoles).values({
      adminUserId: scoped!.id,
      roleId: seeded.roleIds[AdminRole.SiteAdmin]!,
    });
    await h.client.db.insert(adminUserSites).values({
      adminUserId: scoped!.id,
      tenantId: seeded.tenantId,
    });

    const body = await (
      await login('scoped@agentcms.local', ADMIN_PASSWORD)
    ).json();
    const res = await h.app.request('/api/admin/auth/me', {
      headers: { authorization: `Bearer ${body.data.accessToken}` },
    });
    const me = await res.json();
    expect(me.data.isPlatformAdmin).toBe(false);
    const ids = me.data.accessibleSites.map((s: { id: string }) => s.id);
    expect(ids).toContain(seeded.tenantId);
    expect(ids).not.toContain(otherSite!.id);
  });
});
