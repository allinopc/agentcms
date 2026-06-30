/**
 * Verification token service integration tests (Phase 2, Task 13.2).
 *
 * Covers issue → consume happy path and the fail-closed branches: wrong type,
 * wrong tenant, expired, already-consumed, malformed, and forged tokens.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { VerificationType } from '@agentcms/shared';
import { truncateAll } from '../db/test-utils/index.js';
import { seedDatabase } from '../db/seed/seed.js';
import {
  createTestHarness,
  type TestHarness,
} from '../test-support/harness.js';
import { createVerificationService } from './verification-service.js';
import { frontendUsers } from '../db/schema/index.js';
import { hashPassword } from '../auth/password.js';

let h: TestHarness;
let tenantId: string;
let userId: string;

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

beforeEach(async () => {
  await truncateAll(h.client);
  const seeded = await seedDatabase(h.client.db);
  tenantId = seeded.tenantId;
  const [user] = await h.client.db
    .insert(frontendUsers)
    .values({
      tenantId,
      email: 'verify@example.com',
      passwordHash: await hashPassword('supersecret'),
      status: 'pending_verification',
    })
    .returning({ id: frontendUsers.id });
  userId = user!.id;
});

function svc(now?: () => Date) {
  return createVerificationService({
    db: h.client.db,
    salt: h.services.config.apiKeySalt,
    ttlSeconds: 3600,
    now,
  });
}

describe('verification service', () => {
  it('issues a token and consumes it once', async () => {
    const s = svc();
    const issued = await s.issueToken({
      tenantId,
      userId,
      type: VerificationType.EmailVerify,
    });
    expect(issued.token).toContain('.');

    const row = await s.consumeToken(
      tenantId,
      VerificationType.EmailVerify,
      issued.token,
    );
    expect(row).not.toBeNull();
    expect(row!.userId).toBe(userId);
    expect(row!.consumedAt).not.toBeNull();

    // Second consume fails (single-use).
    const again = await s.consumeToken(
      tenantId,
      VerificationType.EmailVerify,
      issued.token,
    );
    expect(again).toBeNull();
  });

  it('rejects a token consumed as the wrong type', async () => {
    const s = svc();
    const issued = await s.issueToken({
      tenantId,
      userId,
      type: VerificationType.PasswordReset,
    });
    const row = await s.consumeToken(
      tenantId,
      VerificationType.EmailVerify,
      issued.token,
    );
    expect(row).toBeNull();
  });

  it('rejects a token from another tenant', async () => {
    const s = svc();
    const issued = await s.issueToken({
      tenantId,
      userId,
      type: VerificationType.EmailVerify,
    });
    const row = await s.consumeToken(
      crypto.randomUUID(),
      VerificationType.EmailVerify,
      issued.token,
    );
    expect(row).toBeNull();
  });

  it('rejects an expired token', async () => {
    const base = new Date('2026-01-01T00:00:00Z');
    const issuer = createVerificationService({
      db: h.client.db,
      salt: h.services.config.apiKeySalt,
      ttlSeconds: 60,
      now: () => base,
    });
    const issued = await issuer.issueToken({
      tenantId,
      userId,
      type: VerificationType.EmailVerify,
    });
    // 2 minutes later, past the 60s TTL.
    const later = new Date(base.getTime() + 120_000);
    const consumer = svc(() => later);
    const row = await consumer.consumeToken(
      tenantId,
      VerificationType.EmailVerify,
      issued.token,
    );
    expect(row).toBeNull();
  });

  it('rejects malformed and forged tokens', async () => {
    const s = svc();
    expect(
      await s.consumeToken(tenantId, VerificationType.EmailVerify, 'garbage'),
    ).toBeNull();
    expect(
      await s.consumeToken(
        tenantId,
        VerificationType.EmailVerify,
        `${crypto.randomUUID()}.forged-secret`,
      ),
    ).toBeNull();
  });
});
