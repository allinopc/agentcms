/**
 * Refresh-token rotation tests (against the test database).
 *
 * Focus: one-time rotation must be atomic. Two concurrent refreshes presenting
 * the same live token must not both succeed (that would mint two live tokens
 * from one, defeating reuse detection). The losing request is treated as reuse
 * and the family is revoked.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq, isNull } from 'drizzle-orm';
import { createTestDbClient, truncateAll } from '../db/test-utils/index.js';
import type { DbClient } from '../db/client.js';
import { tenants, adminUsers, adminRefreshTokens } from '../db/schema/index.js';
import { hashPassword } from './password.js';
import {
  createRefreshTokenService,
  RefreshTokenError,
  type RefreshTokenService,
} from './refresh-token.js';

let client: DbClient;
let svc: RefreshTokenService;
let userId: string;

beforeAll(() => {
  client = createTestDbClient();
  svc = createRefreshTokenService({ db: client.db, ttlSeconds: 3600 });
});

afterAll(async () => {
  await client.close();
});

beforeEach(async () => {
  await truncateAll(client);
  const [tenant] = await client.db
    .insert(tenants)
    .values({ name: 'A', slug: 'site-a' })
    .returning({ id: tenants.id });
  const [user] = await client.db
    .insert(adminUsers)
    .values({
      tenantId: tenant!.id,
      email: 'admin@site.local',
      passwordHash: await hashPassword('supersecret123'),
      displayName: 'Admin',
      status: 'active',
    })
    .returning({ id: adminUsers.id });
  userId = user!.id;
});

describe('rotate', () => {
  it('rotates a live token to a new one and revokes the old', async () => {
    const first = await svc.issueForUser(userId);
    const { issued } = await svc.rotate(first.token);
    expect(issued.token).not.toBe(first.token);
    expect(issued.familyId).toBe(first.familyId);

    // The original is now revoked; presenting it again is reuse.
    await expect(svc.rotate(first.token)).rejects.toMatchObject({
      reason: 'revoked_reuse',
    });
  });

  it('grants exactly one new token when the same token is refreshed concurrently', async () => {
    const first = await svc.issueForUser(userId);

    // Fire two refreshes of the SAME live token at once.
    const results = await Promise.allSettled([
      svc.rotate(first.token),
      svc.rotate(first.token),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );

    // Exactly one wins; the loser is treated as reuse, not a second live token.
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toBeInstanceOf(RefreshTokenError);
    expect((rejected[0]!.reason as RefreshTokenError).reason).toBe(
      'revoked_reuse',
    );

    // The loser revokes the family, so NO live token survives.
    const live = await client.db
      .select()
      .from(adminRefreshTokens)
      .where(isNull(adminRefreshTokens.revokedAt));
    expect(live).toHaveLength(0);
  });

  it('revokes the whole family on reuse of an already-rotated token', async () => {
    const first = await svc.issueForUser(userId);
    const { issued: second } = await svc.rotate(first.token);

    // Replay the consumed first token → family revoked.
    await expect(svc.rotate(first.token)).rejects.toMatchObject({
      reason: 'revoked_reuse',
    });

    // The still-valid second token is now dead too (family deleted).
    await expect(svc.rotate(second.token)).rejects.toMatchObject({
      reason: 'not_found',
    });
    const rows = await client.db
      .select()
      .from(adminRefreshTokens)
      .where(eq(adminRefreshTokens.userId, userId));
    expect(rows).toHaveLength(0);
  });
});
