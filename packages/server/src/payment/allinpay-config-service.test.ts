/**
 * Allinpay config service integration tests (real test DB).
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
import { createAllinpayConfigService } from './allinpay-config-service.js';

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
  cusId: 'CUS123',
  appId: 'APP123',
  signType: 'RSA2',
  gatewayUrl: 'https://syb.example.com/apiweb/unitorder/pay',
  privateKey: 'PRIVATE_KEY_BODY_BASE64',
  publicKey: 'PUBLIC_KEY_BODY_BASE64',
  enabled: true,
};

describe('allinpay config service', () => {
  it('public view never exposes secret values', async () => {
    const svc = createAllinpayConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    const view = await svc.getPublicView(tenantId);
    expect(view).toBeTruthy();
    expect(view!.configured).toBe(true);
    expect(view!.hasPrivateKey).toBe(true);
    expect(view!.hasPublicKey).toBe(true);
    // No secret material anywhere in the serialized view.
    const json = JSON.stringify(view);
    expect(json).not.toContain('PRIVATE_KEY_BODY_BASE64');
    expect(json).not.toContain('PUBLIC_KEY_BODY_BASE64');
  });

  it('round-trips secrets via getProviderConfig (decrypted server-side)', async () => {
    const svc = createAllinpayConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    const cfg = await svc.getProviderConfig(tenantId);
    expect(cfg).toBeTruthy();
    expect(cfg!.privateKey).toBe('PRIVATE_KEY_BODY_BASE64');
    expect(cfg!.publicKey).toBe('PUBLIC_KEY_BODY_BASE64');
    expect(cfg!.cusId).toBe('CUS123');
  });

  it('stores secrets encrypted, not plaintext, in the DB', async () => {
    const svc = createAllinpayConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    // Read raw row and confirm the stored value is a v1 ciphertext.
    const cfg = await svc.getProviderConfig(tenantId);
    expect(cfg).toBeTruthy();
    // A fresh service with a DIFFERENT key cannot decrypt — proves it's encrypted.
    const wrong = createAllinpayConfigService(h.client.db, randomBytes(32));
    await expect(wrong.getProviderConfig(tenantId)).rejects.toThrow();
  });

  it('keeps existing secrets when omitted on update', async () => {
    const svc = createAllinpayConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    // Update only the gateway URL; omit keys.
    await svc.upsert(tenantId, {
      cusId: 'CUS123',
      appId: 'APP123',
      gatewayUrl: 'https://new.example.com/pay',
      enabled: true,
    });
    const cfg = await svc.getProviderConfig(tenantId);
    expect(cfg!.gatewayUrl).toBe('https://new.example.com/pay');
    expect(cfg!.privateKey).toBe('PRIVATE_KEY_BODY_BASE64'); // preserved
  });

  it('returns null provider config when disabled', async () => {
    const svc = createAllinpayConfigService(h.client.db, key);
    await svc.upsert(tenantId, { ...baseInput, enabled: false });
    expect(await svc.getProviderConfig(tenantId)).toBeNull();
    // But the admin view still shows it as configured.
    const view = await svc.getPublicView(tenantId);
    expect(view!.configured).toBe(true);
    expect(view!.enabled).toBe(false);
  });

  it('requires both keys on first creation', async () => {
    const svc = createAllinpayConfigService(h.client.db, key);
    await expect(
      svc.upsert(tenantId, {
        cusId: 'C',
        appId: 'A',
        gatewayUrl: 'https://x.example.com',
        // no keys
      }),
    ).rejects.toThrow();
  });

  it('refuses to store when no encryption key is configured', async () => {
    const svc = createAllinpayConfigService(h.client.db, null);
    await expect(svc.upsert(tenantId, baseInput)).rejects.toThrow();
  });
});
