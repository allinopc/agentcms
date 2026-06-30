/**
 * Alipay config service integration tests (real test DB).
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
import { createAlipayConfigService } from './alipay-config-service.js';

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
  appId: '2021000000000000',
  gatewayUrl: 'https://openapi.alipay.com/gateway.do',
  privateKey: 'ALIPAY_PRIVATE_KEY_BODY',
  publicKey: 'ALIPAY_PUBLIC_KEY_BODY',
  enabled: true,
};

describe('alipay config service', () => {
  it('public view never exposes secret values', async () => {
    const svc = createAlipayConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    const view = await svc.getPublicView(tenantId);
    expect(view).toBeTruthy();
    expect(view!.configured).toBe(true);
    expect(view!.appId).toBe('2021000000000000');
    expect(view!.hasPrivateKey).toBe(true);
    expect(view!.hasPublicKey).toBe(true);
    const json = JSON.stringify(view);
    expect(json).not.toContain('ALIPAY_PRIVATE_KEY_BODY');
    expect(json).not.toContain('ALIPAY_PUBLIC_KEY_BODY');
  });

  it('round-trips secrets via getProviderConfig (decrypted server-side)', async () => {
    const svc = createAlipayConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    const cfg = await svc.getProviderConfig(tenantId);
    expect(cfg).toBeTruthy();
    expect(cfg!.privateKey).toBe('ALIPAY_PRIVATE_KEY_BODY');
    expect(cfg!.publicKey).toBe('ALIPAY_PUBLIC_KEY_BODY');
    expect(cfg!.appId).toBe('2021000000000000');
  });

  it('stores secrets encrypted (a wrong key cannot decrypt)', async () => {
    const svc = createAlipayConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    const wrong = createAlipayConfigService(h.client.db, randomBytes(32));
    await expect(wrong.getProviderConfig(tenantId)).rejects.toThrow();
  });

  it('keeps existing secrets when omitted on update', async () => {
    const svc = createAlipayConfigService(h.client.db, key);
    await svc.upsert(tenantId, baseInput);
    await svc.upsert(tenantId, {
      appId: '2021000000000000',
      gatewayUrl: 'https://openapidev.alipay.com/gateway.do',
      enabled: true,
    });
    const cfg = await svc.getProviderConfig(tenantId);
    expect(cfg!.gatewayUrl).toBe('https://openapidev.alipay.com/gateway.do');
    expect(cfg!.privateKey).toBe('ALIPAY_PRIVATE_KEY_BODY'); // preserved
  });

  it('returns null provider config when disabled', async () => {
    const svc = createAlipayConfigService(h.client.db, key);
    await svc.upsert(tenantId, { ...baseInput, enabled: false });
    expect(await svc.getProviderConfig(tenantId)).toBeNull();
    const view = await svc.getPublicView(tenantId);
    expect(view!.configured).toBe(true);
    expect(view!.enabled).toBe(false);
  });

  it('requires both keys on first creation', async () => {
    const svc = createAlipayConfigService(h.client.db, key);
    await expect(
      svc.upsert(tenantId, {
        appId: '2021000000000000',
        gatewayUrl: 'https://openapi.alipay.com/gateway.do',
      }),
    ).rejects.toThrow();
  });

  it('refuses to store when no encryption key is configured', async () => {
    const svc = createAlipayConfigService(h.client.db, null);
    await expect(svc.upsert(tenantId, baseInput)).rejects.toThrow();
  });
});
