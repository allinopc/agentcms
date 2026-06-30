/**
 * Media service integration tests (Phase 5).
 *
 * Exercises upload validation, tenant-scoped list/get/delete, and that delete
 * removes the stored object. A fake in-memory storage provider stands in for
 * disk/R2 so the test asserts on what the service hands the provider.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDbClient, truncateAll } from '../db/test-utils/index.js';
import { createMediaService } from './media-service.js';
import type { StorageProvider } from '../storage/storage-provider.js';
import { tenants } from '../db/schema/index.js';

/** Records every put/remove so tests can assert on storage interactions. */
function fakeStorage(): StorageProvider & {
  objects: Map<string, Buffer>;
} {
  const objects = new Map<string, Buffer>();
  return {
    objects,
    async put(key, body) {
      objects.set(key, body);
    },
    async remove(key) {
      objects.delete(key);
    },
    publicUrl(key) {
      return `/media/${key}`;
    },
  };
}

const client = createTestDbClient();
const { db } = client;

async function makeTenant(slug: string): Promise<string> {
  const [row] = await db
    .insert(tenants)
    .values({ name: slug, slug })
    .returning({ id: tenants.id });
  return row!.id;
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

beforeEach(async () => {
  await truncateAll(client);
});

describe('media service', () => {
  it('uploads a valid image, stores bytes, and derives a url', async () => {
    const storage = fakeStorage();
    const svc = createMediaService({ db, storage });
    const tenantId = await makeTenant('site-a');

    const asset = await svc.upload({
      tenantId,
      filename: 'logo.png',
      mimeType: 'image/png',
      body: PNG,
      uploadedBy: { type: 'admin', id: null },
    });

    expect(asset.sizeBytes).toBe(PNG.length);
    expect(asset.url).toBe(`/media/${asset.storageKey}`);
    expect(asset.storageKey.startsWith(`${tenantId}/`)).toBe(true);
    expect(storage.objects.get(asset.storageKey)).toEqual(PNG);
  });

  it('rejects an unsupported mime type', async () => {
    const svc = createMediaService({ db, storage: fakeStorage() });
    const tenantId = await makeTenant('site-b');
    await expect(
      svc.upload({
        tenantId,
        filename: 'evil.exe',
        mimeType: 'application/octet-stream',
        body: PNG,
        uploadedBy: { type: 'admin', id: null },
      }),
    ).rejects.toThrow();
  });

  it('rejects an empty file', async () => {
    const svc = createMediaService({ db, storage: fakeStorage() });
    const tenantId = await makeTenant('site-c');
    await expect(
      svc.upload({
        tenantId,
        filename: 'empty.png',
        mimeType: 'image/png',
        body: Buffer.alloc(0),
        uploadedBy: { type: 'admin', id: null },
      }),
    ).rejects.toThrow();
  });

  it('lists and gets only the active tenant media', async () => {
    const storage = fakeStorage();
    const svc = createMediaService({ db, storage });
    const tenantA = await makeTenant('site-d');
    const tenantB = await makeTenant('site-e');

    const a = await svc.upload({
      tenantId: tenantA,
      filename: 'a.png',
      mimeType: 'image/png',
      body: PNG,
      uploadedBy: { type: 'admin', id: null },
    });

    expect(await svc.list(tenantA)).toHaveLength(1);
    expect(await svc.list(tenantB)).toHaveLength(0);
    expect(await svc.getById(tenantA, a.id)).toBeTruthy();
    // Cross-tenant read returns nothing.
    expect(await svc.getById(tenantB, a.id)).toBeUndefined();
  });

  it('delete removes the stored object and the row', async () => {
    const storage = fakeStorage();
    const svc = createMediaService({ db, storage });
    const tenantId = await makeTenant('site-f');

    const a = await svc.upload({
      tenantId,
      filename: 'a.png',
      mimeType: 'image/png',
      body: PNG,
      uploadedBy: { type: 'admin', id: null },
    });

    await svc.remove(tenantId, a.id);
    expect(storage.objects.has(a.storageKey)).toBe(false);
    expect(await svc.getById(tenantId, a.id)).toBeUndefined();
  });

  it('cannot delete another tenant media (404)', async () => {
    const svc = createMediaService({ db, storage: fakeStorage() });
    const tenantA = await makeTenant('site-g');
    const tenantB = await makeTenant('site-h');
    const a = await svc.upload({
      tenantId: tenantA,
      filename: 'a.png',
      mimeType: 'image/png',
      body: PNG,
      uploadedBy: { type: 'admin', id: null },
    });
    await expect(svc.remove(tenantB, a.id)).rejects.toThrow();
  });
});
