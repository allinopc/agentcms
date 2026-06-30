/**
 * Public registration + verification + password-reset integration tests
 * (Phase 2, Tasks 13.3–13.5).
 *
 * Drives the full flows through the Hono app with a capturing notifier so the
 * one-time tokens can be extracted (they are never stored in plaintext).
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

/** Captures delivered messages so tests can read the one-time tokens. */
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

beforeAll(() => {
  h = createTestHarness({ notifier: capturingNotifier });
});

afterAll(async () => {
  await h.close();
});

beforeEach(async () => {
  await truncateAll(h.client);
  await seedDatabase(h.client.db);
  sent.length = 0;
  const [site] = await h.client.db
    .select({ slug: tenants.slug })
    .from(tenants)
    .limit(1);
  siteSlug = site!.slug;
});

function post(path: string, body: unknown) {
  return h.app.request(`/api/public/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Pulls the last `<uuid>.<secret>` token out of a captured message. */
function lastToken(): string {
  const body = sent[sent.length - 1] ?? '';
  const match = /([0-9a-f-]{36}\.[a-f0-9]+)/i.exec(body);
  if (!match) throw new Error(`no token in message: ${body}`);
  return match[1]!;
}

describe('public registration', () => {
  it('registers a pending user and delivers a verification token', async () => {
    const res = await post('/register', {
      site: siteSlug,
      email: 'newuser@example.com',
      password: 'supersecret',
      nickname: 'New User',
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.data.status).toBe(UserStatus.PendingVerification);
    expect(body.data).not.toHaveProperty('passwordHash');
    expect(sent).toHaveLength(1);
  });

  it('rejects a duplicate email on the same site (409)', async () => {
    await post('/register', {
      site: siteSlug,
      email: 'dup@example.com',
      password: 'supersecret',
    });
    const res = await post('/register', {
      site: siteSlug,
      email: 'dup@example.com',
      password: 'supersecret',
    });
    expect(res.status).toBe(409);
  });

  it('rejects an unknown site (400)', async () => {
    const res = await post('/register', {
      site: 'no-such-site',
      email: 'x@example.com',
      password: 'supersecret',
    });
    expect(res.status).toBe(400);
  });

  it('rejects a weak password (400)', async () => {
    const res = await post('/register', {
      site: siteSlug,
      email: 'weak@example.com',
      password: '123',
    });
    expect(res.status).toBe(400);
  });

  it('allows the same email on a different site (tenant isolation)', async () => {
    const [other] = await h.client.db
      .insert(tenants)
      .values({ name: 'Other', slug: 'other-site-reg' })
      .returning({ slug: tenants.slug });
    await post('/register', {
      site: siteSlug,
      email: 'shared@example.com',
      password: 'supersecret',
    });
    const res = await post('/register', {
      site: other!.slug,
      email: 'shared@example.com',
      password: 'supersecret',
    });
    expect(res.status).toBe(201);
  });
});

describe('account verification', () => {
  it('activates a pending account with a valid token', async () => {
    await post('/register', {
      site: siteSlug,
      email: 'verifyme@example.com',
      password: 'supersecret',
    });
    const token = lastToken();
    const res = await post('/verify', { site: siteSlug, token });
    expect(res.status).toBe(200);

    const [user] = await h.client.db
      .select()
      .from(frontendUsers)
      .where(eq(frontendUsers.email, 'verifyme@example.com'))
      .limit(1);
    expect(user!.status).toBe(UserStatus.Active);
  });

  it('rejects a reused token (single-use)', async () => {
    await post('/register', {
      site: siteSlug,
      email: 'once@example.com',
      password: 'supersecret',
    });
    const token = lastToken();
    await post('/verify', { site: siteSlug, token });
    const again = await post('/verify', { site: siteSlug, token });
    expect(again.status).toBe(401);
  });

  it('rejects a forged token', async () => {
    const res = await post('/verify', {
      site: siteSlug,
      token: `${crypto.randomUUID()}.forged`,
    });
    expect(res.status).toBe(401);
  });
});

describe('forgot / reset password', () => {
  async function registerAndActivate(email: string) {
    await post('/register', { site: siteSlug, email, password: 'supersecret' });
    const token = lastToken();
    await post('/verify', { site: siteSlug, token });
  }

  it('always returns 200 for forgot-password (anti-enumeration)', async () => {
    const known = await post('/forgot-password', {
      site: siteSlug,
      identifier: 'ghost@example.com',
    });
    expect(known.status).toBe(200);
  });

  it('resets the password and invalidates old refresh tokens', async () => {
    await registerAndActivate('resetme@example.com');

    // Log in to obtain a refresh token.
    const login = await post('/login', {
      site: siteSlug,
      identifier: 'resetme@example.com',
      password: 'supersecret',
    });
    const oldRefresh = (await login.json()).data.refreshToken;

    // Request + perform a reset.
    sent.length = 0;
    await post('/forgot-password', {
      site: siteSlug,
      identifier: 'resetme@example.com',
    });
    const resetToken = lastToken();
    const reset = await post('/reset-password', {
      site: siteSlug,
      token: resetToken,
      newPassword: 'brandnewsecret',
    });
    expect(reset.status).toBe(200);

    // New password works.
    const relogin = await post('/login', {
      site: siteSlug,
      identifier: 'resetme@example.com',
      password: 'brandnewsecret',
    });
    expect(relogin.status).toBe(200);

    // Old refresh token is now rejected.
    const refresh = await post('/refresh', { refreshToken: oldRefresh });
    expect(refresh.status).toBe(401);
  });

  it('rejects a weak new password (400)', async () => {
    await registerAndActivate('weakreset@example.com');
    await post('/forgot-password', {
      site: siteSlug,
      identifier: 'weakreset@example.com',
    });
    const token = lastToken();
    const res = await post('/reset-password', {
      site: siteSlug,
      token,
      newPassword: '123',
    });
    expect(res.status).toBe(400);
  });

  it('rejects a forged reset token (401)', async () => {
    const res = await post('/reset-password', {
      site: siteSlug,
      token: `${crypto.randomUUID()}.forged`,
      newPassword: 'brandnewsecret',
    });
    expect(res.status).toBe(401);
  });
});
