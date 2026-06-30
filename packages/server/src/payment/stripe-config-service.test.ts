/**
 * Stripe config service integration tests (real test DB).
 *
 * Verifies the secret-at-rest boundary: the admin-facing view never exposes key
 * material, secrets survive a round-trip via getProviderConfig, omitted secrets
 * are preserved on update, and a disabled config yields no live provider.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { createTestHarness, type TestHarness } from '../test-support/harness.js';
import { truncateAll } from '../db/test-utils/index.js';
import { seedDatabase } from '../db/seed/seed.js';
import { createStripeConfigService } from './stripe-config-service.js';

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
  secretKey: 'sk_test_SECRET_KEY_BODY',
  webhookSecret: 'whsec_WEBHOOK_SECRET_BODY',
  enabled: true,
};

describe('stripe config service', () => {
  it('public view never exposes secret values', async () => {
    const svc = createStripeConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    const view = await svc.getPublicView(tenantId);
    expect(view).toBeTruthy();
    expect(view!.configured).toBe(true);
    expect(view!.hasSecretKey).toBe(true);
    expect(view!.hasWebhookSecret).toBe(true);
    const json = JSON.stringify(view);
    expect(json).not.toContain('sk_test_SECRET_KEY_BODY');
    expect(json).not.toContain('whsec_WEBHOOK_SECRET_BODY');
  });

  it('round-trips secrets via getProviderConfig (decrypted server-side)', async () => {
    const svc = createStripeConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    const cfg = await svc.getProviderConfig(tenantId);
    expect(cfg).toBeTruthy();
    expect(cfg!.secretKey).toBe('sk_test_SECRET_KEY_BODY');
    expect(cfg!.webhookSecret).toBe('whsec_WEBHOOK_SECRET_BODY');
  });

  it('stores secrets encrypted (a wrong key cannot decrypt)', async () => {
    const svc = createStripeConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    const wrong = createStripeConfigService(h.client.db, randomBytes(32));
    await expect(wrong.getProviderConfig(tenantId)).rejects.toThrow();
  });

  it('keeps existing secrets when omitted on update', async () => {
    const svc = createStripeConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    // Toggle enabled only; omit secrets.
    await svc.upsert(tenantId, { enabled: true });
    const cfg = await svc.getProviderConfig(tenantId);
    expect(cfg!.secretKey).toBe('sk_test_SECRET_KEY_BODY'); // preserved
    expect(cfg!.webhookSecret).toBe('whsec_WEBHOOK_SECRET_BODY'); // preserved
  });

  it('returns null provider config when disabled', async () => {
    const svc = createStripeConfigService(h.client.db, key);
    await svc.upsert(tenantId, { ...baseInput, enabled: false });
    expect(await svc.getProviderConfig(tenantId)).toBeNull();
    const view = await svc.getPublicView(tenantId);
    expect(view!.configured).toBe(true);
    expect(view!.enabled).toBe(false);
  });

  it('requires both secrets on first creation', async () => {
    const svc = createStripeConfigService(h.client.db, key);
    await expect(
      svc.upsert(tenantId, { secretKey: 'sk_only' }),
    ).rejects.toThrow();
  });

  it('refuses to store when no encryption key is configured', async () => {
    const svc = createStripeConfigService(h.client.db, null);
    await expect(svc.upsert(tenantId, baseInput)).rejects.toThrow();
  });
});
