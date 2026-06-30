/**
 * API key service unit/integration tests (against the test database).
 *
 * Confirms: created keys verify, the stored record carries no plaintext,
 * forbidden scopes are rejected, and verification handles disabled/expired.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { AgentAllowedAction, AgentForbiddenAction } from '@agentcms/shared';
import { createTestDbClient, truncateAll } from '../db/test-utils/index.js';
import type { DbClient } from '../db/client.js';
import { createApiKeyService, InvalidScopeError } from './api-key-service.js';
import { tenants, apiKeys } from '../db/schema/index.js';

let client: DbClient;
let tenantId: string;
const service = () =>
  createApiKeyService({ db: client.db, salt: 'unit-test-salt' });

beforeAll(() => {
  client = createTestDbClient();
});

afterAll(async () => {
  await client.close();
});

beforeEach(async () => {
  await truncateAll(client);
  const [t] = await client.db
    .insert(tenants)
    .values({ name: 'T', slug: 'akt' })
    .returning({ id: tenants.id });
  tenantId = t!.id;
});

describe('api key service', () => {
  it('creates a verifiable key and never stores plaintext', async () => {
    const svc = service();
    const created = await svc.create({
      tenantId,
      name: 'k',
      scope: [AgentAllowedAction.ReadContent],
    });
    expect(created.plaintext.startsWith('ak_')).toBe(true);
    expect(created.record).not.toHaveProperty('keyHash');

    // The DB row stores a hash, not the plaintext secret.
    const [row] = await client.db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.id, created.record.id));
    expect(row!.keyHash).not.toContain(created.plaintext);
    expect(created.plaintext).not.toContain(row!.keyHash);

    const verified = await svc.verify(created.plaintext);
    expect(verified.ok).toBe(true);
    expect(verified.key?.tenantId).toBe(tenantId);
  });

  it('rejects forbidden scope at creation', async () => {
    const svc = service();
    await expect(
      svc.create({
        tenantId,
        name: 'bad',
        scope: [AgentAllowedAction.ReadContent, AgentForbiddenAction.ModifyUser],
      }),
    ).rejects.toBeInstanceOf(InvalidScopeError);
  });

  it('fails verification for malformed/unknown keys', async () => {
    const svc = service();
    expect((await svc.verify('not-a-key')).reason).toBe('malformed');
    // Well-formed prefix but non-UUID id is treated as malformed (no DB hit).
    expect((await svc.verify('ak_abc.def')).reason).toBe('malformed');
    // Well-formed UUID id that does not exist → not_found.
    expect(
      (await svc.verify('ak_00000000-0000-0000-0000-000000000000.secret'))
        .reason,
    ).toBe('not_found');
  });

  it('reports disabled and expired keys', async () => {
    const svc = service();
    const created = await svc.create({
      tenantId,
      name: 'k',
      scope: [AgentAllowedAction.ReadContent],
    });
    await client.db
      .update(apiKeys)
      .set({ enabled: false })
      .where(eq(apiKeys.id, created.record.id));
    expect((await svc.verify(created.plaintext)).reason).toBe('disabled');

    await client.db
      .update(apiKeys)
      .set({ enabled: true, expiresAt: new Date(Date.now() - 1000) })
      .where(eq(apiKeys.id, created.record.id));
    expect((await svc.verify(created.plaintext)).reason).toBe('expired');
  });
});
