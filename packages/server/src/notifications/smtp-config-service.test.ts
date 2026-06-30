/**
 * SMTP config service integration tests (real test DB).
 *
 * Verifies the secret-at-rest boundary: the admin-facing view never exposes the
 * password, it survives a round-trip via getDeliveryConfig, an omitted password
 * is preserved on update, and a disabled config yields no delivery config.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { createTestHarness, type TestHarness } from '../test-support/harness.js';
import { truncateAll } from '../db/test-utils/index.js';
import { seedDatabase } from '../db/seed/seed.js';
import { createSmtpConfigService } from './smtp-config-service.js';

let h: TestHarness;
let tenantId: string;
const key = randomBytes(32);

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
});

const baseInput = {
  host: 'smtp.example.com',
  port: 587,
  username: 'mailer@example.com',
  password: 'SMTP_PASSWORD_BODY',
  fromAddress: 'AgentCMS <no-reply@example.com>',
  enabled: true,
};

describe('smtp config service', () => {
  it('public view never exposes the password', async () => {
    const svc = createSmtpConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    const view = await svc.getPublicView(tenantId);
    expect(view).toBeTruthy();
    expect(view!.configured).toBe(true);
    expect(view!.host).toBe('smtp.example.com');
    expect(view!.hasPassword).toBe(true);
    const json = JSON.stringify(view);
    expect(json).not.toContain('SMTP_PASSWORD_BODY');
  });

  it('round-trips the password via getDeliveryConfig (decrypted server-side)', async () => {
    const svc = createSmtpConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    const cfg = await svc.getDeliveryConfig(tenantId);
    expect(cfg).toBeTruthy();
    expect(cfg!.password).toBe('SMTP_PASSWORD_BODY');
    expect(cfg!.host).toBe('smtp.example.com');
    expect(cfg!.fromAddress).toBe('AgentCMS <no-reply@example.com>');
  });

  it('stores the password encrypted (a wrong key cannot decrypt)', async () => {
    const svc = createSmtpConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    const wrong = createSmtpConfigService(h.client.db, randomBytes(32));
    await expect(wrong.getDeliveryConfig(tenantId)).rejects.toThrow();
  });

  it('keeps the existing password when omitted on update', async () => {
    const svc = createSmtpConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    await svc.upsert(tenantId, {
      host: 'smtp.new.example.com',
      fromAddress: 'AgentCMS <no-reply@example.com>',
      enabled: true,
    });
    const cfg = await svc.getDeliveryConfig(tenantId);
    expect(cfg!.host).toBe('smtp.new.example.com');
    expect(cfg!.password).toBe('SMTP_PASSWORD_BODY'); // preserved
  });

  it('allows an empty password (unauthenticated relay)', async () => {
    const svc = createSmtpConfigService(h.client.db, key);
    await svc.upsert(tenantId, {
      host: 'relay.internal',
      fromAddress: 'noreply@internal',
      enabled: true,
    });
    const cfg = await svc.getDeliveryConfig(tenantId);
    expect(cfg).toBeTruthy();
    expect(cfg!.password).toBe('');
  });

  it('returns null delivery config when disabled', async () => {
    const svc = createSmtpConfigService(h.client.db, key);
    await svc.upsert(tenantId, { ...baseInput, enabled: false });
    expect(await svc.getDeliveryConfig(tenantId)).toBeNull();
    const view = await svc.getPublicView(tenantId);
    expect(view!.configured).toBe(true);
    expect(view!.enabled).toBe(false);
  });

  it('requires host and fromAddress', async () => {
    const svc = createSmtpConfigService(h.client.db, key);
    await expect(
      svc.upsert(tenantId, { host: '', fromAddress: '' }),
    ).rejects.toThrow();
  });

  it('refuses to store a password when no encryption key is configured', async () => {
    const svc = createSmtpConfigService(h.client.db, null);
    await expect(svc.upsert(tenantId, baseInput)).rejects.toThrow();
  });
});
