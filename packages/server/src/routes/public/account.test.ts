/**
 * Public account self-service integration tests (Phase 2, M14).
 *
 * Covers require-frontend-auth (rejects disabled users), profile read/update,
 * email-change re-verification, change-password (old-token invalidation), and
 * logout.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { UserStatus } from '@agentcms/shared';
import { truncateAll } from '../../db/test-utils/index.js';
import { seedDatabase } from '../../db/seed/seed.js';
import {
  createTestHarness,
  type TestHarness,
} from '../../test-support/harness.js';
import type { Notifier } from '../../notifications/notifier.js';
import { tenants, frontendUsers } from '../../db/schema/index.js';
import { hashPassword } from '../../auth/password.js';

const sent: string[] = [];
const capturingNotifier: Notifier = {
  async sendEmail(m) {
    sent.push(m.body);
  },
  async sendSms(m) {
    sent.push(m.body);
  },
};

let h: TestHarness;
let siteSlug: string;
let tenantId: string;

beforeAll(() => {
  h = createTestHarness({ notifier: capturingNotifier });
});

afterAll(async () => {
  await h.close();
});

beforeEach(async () => {
  await truncateAll(h.client);
  const seeded = await seedDatabase(h.client.db);
  tenantId = seeded.tenantId;
  sent.length = 0;
  const [site] = await h.client.db
    .select({ slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  siteSlug = site!.slug;
});

async function createActiveUser(email: string, password = 'supersecret') {
  await h.client.db.insert(frontendUsers).values({
    tenantId,
    email,
    passwordHash: await hashPassword(password),
    status: UserStatus.Active,
    nickname: 'Tester',
  });
}

/** Logs in and returns the access + refresh tokens. */
async function login(identifier: string, password = 'supersecret') {
  const res = await h.app.request('/api/public/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ site: siteSlug, identifier, password }),
  });
  const body = await res.json();
  return body.data as { accessToken: string; refreshToken: string };
}

function authed(path: string, token: string, method = 'GET', body?: unknown) {
  return h.app.request(`/api/public/account${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('require-frontend-auth', () => {
  it('rejects requests without a token (401)', async () => {
    const res = await h.app.request('/api/public/account/me');
    expect(res.status).toBe(401);
  });

  it('rejects a disabled user even with a valid token', async () => {
    await createActiveUser('disableme@example.com');
    const { accessToken } = await login('disableme@example.com');

    // Disable after issuing the token.
    await h.client.db
      .update(frontendUsers)
      .set({ status: UserStatus.Disabled })
      .where(eq(frontendUsers.email, 'disableme@example.com'));

    const res = await authed('/me', accessToken);
    expect(res.status).toBe(401);
  });
});

describe('profile read/update', () => {
  it('returns the profile without a password hash', async () => {
    await createActiveUser('me@example.com');
    const { accessToken } = await login('me@example.com');
    const res = await authed('/me', accessToken);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.email).toBe('me@example.com');
    expect(body.data).not.toHaveProperty('passwordHash');
  });

  it('updates nickname without re-verification', async () => {
    await createActiveUser('nick@example.com');
    const { accessToken } = await login('nick@example.com');
    const res = await authed('/me', accessToken, 'PATCH', {
      nickname: 'Updated Name',
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.nickname).toBe('Updated Name');
    expect(body.data.status).toBe(UserStatus.Active);
  });

  it('changing email resets to pending_verification and sends a token', async () => {
    await createActiveUser('changeemail@example.com');
    const { accessToken } = await login('changeemail@example.com');
    sent.length = 0;
    const res = await authed('/me', accessToken, 'PATCH', {
      email: 'newaddr@example.com',
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.email).toBe('newaddr@example.com');
    expect(body.data.status).toBe(UserStatus.PendingVerification);
    expect(sent).toHaveLength(1);
  });

  it('rejects an email already used on the same site (409)', async () => {
    await createActiveUser('taken@example.com');
    await createActiveUser('mover@example.com');
    const { accessToken } = await login('mover@example.com');
    const res = await authed('/me', accessToken, 'PATCH', {
      email: 'taken@example.com',
    });
    expect(res.status).toBe(409);
  });
});

describe('change-password', () => {
  it('rejects a wrong current password (401)', async () => {
    await createActiveUser('pw@example.com');
    const { accessToken } = await login('pw@example.com');
    const res = await authed('/change-password', accessToken, 'POST', {
      oldPassword: 'wrongpassword',
      newPassword: 'brandnewsecret',
    });
    expect(res.status).toBe(401);
  });

  it('changes the password and invalidates old refresh tokens', async () => {
    await createActiveUser('pwchange@example.com');
    const { accessToken, refreshToken } = await login('pwchange@example.com');

    const res = await authed('/change-password', accessToken, 'POST', {
      oldPassword: 'supersecret',
      newPassword: 'brandnewsecret',
    });
    expect(res.status).toBe(200);

    // Old refresh token no longer works.
    const refresh = await h.app.request('/api/public/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    expect(refresh.status).toBe(401);

    // New password logs in.
    const relog = await login('pwchange@example.com', 'brandnewsecret');
    expect(relog.accessToken).toBeTruthy();
  });

  it('rejects a weak new password (400)', async () => {
    await createActiveUser('weakpw@example.com');
    const { accessToken } = await login('weakpw@example.com');
    const res = await authed('/change-password', accessToken, 'POST', {
      oldPassword: 'supersecret',
      newPassword: '123',
    });
    expect(res.status).toBe(400);
  });
});

describe('logout', () => {
  it('revokes refresh tokens', async () => {
    await createActiveUser('logout@example.com');
    const { accessToken, refreshToken } = await login('logout@example.com');

    const res = await authed('/logout', accessToken, 'POST', {});
    expect(res.status).toBe(200);

    const refresh = await h.app.request('/api/public/auth/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    expect(refresh.status).toBe(401);
  });
});
