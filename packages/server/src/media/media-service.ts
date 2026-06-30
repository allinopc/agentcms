/**
 * Media service (Phase 5).
 *
 * Owns the upload flow: validate (mime allowlist + size cap), generate a
 * tenant-namespaced storage key, write the bytes to the storage provider, then
 * record metadata. List/get/delete are tenant-scoped; delete removes the stored
 * object before the row so a failed storage delete never orphans metadata.
 *
 * Both admins and Agents upload through this service; `uploadedBy` records who.
 */

import { eq, and, desc } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import type { Database } from '../db/client.js';
import { media, type Media } from '../db/schema/index.js';
import { ValidationError, NotFoundError } from '../errors/app-error.js';
import type { StorageProvider } from '../storage/storage-provider.js';

/**
 * Image types allowed in phase 1 (the only media the admin UI needs).
 *
 * SVG is deliberately excluded: it is an active document format (can carry
 * <script>/on* handlers) and the bytes are served back with their stored
 * content-type, so allowing it would be a stored-XSS vector. Re-add only behind
 * server-side SVG sanitization + a Content-Disposition: attachment response.
 */
const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
]);

/** 10 MiB cap — generous for images, bounds memory for the proxy upload. */
const MAX_SIZE_BYTES = 10 * 1024 * 1024;

export interface UploadInput {
  tenantId: string;
  filename: string;
  mimeType: string;
  body: Buffer;
  uploadedBy: { type: string; id: string | null };
}

export interface MediaWithUrl extends Media {
  url: string;
}

export interface MediaService {
  upload(input: UploadInput): Promise<MediaWithUrl>;
  list(tenantId: string): Promise<MediaWithUrl[]>;
  getById(tenantId: string, id: string): Promise<MediaWithUrl | undefined>;
  remove(tenantId: string, id: string): Promise<void>;
}

export interface CreateMediaServiceOptions {
  db: Database;
  storage: StorageProvider;
}

export function createMediaService(
  options: CreateMediaServiceOptions,
): MediaService {
  const { db, storage } = options;

  const withUrl = (row: Media): MediaWithUrl => ({
    ...row,
    url: storage.publicUrl(row.storageKey),
  });

  return {
    async upload({ tenantId, filename, mimeType, body, uploadedBy }) {
      const details: Record<string, string[]> = {};
      if (!filename.trim()) details.filename = ['required'];
      if (!ALLOWED_MIME.has(mimeType)) details.mimeType = ['unsupported'];
      if (body.length === 0) details.body = ['empty'];
      else if (body.length > MAX_SIZE_BYTES) details.body = ['too_large'];
      if (Object.keys(details).length > 0) {
        throw new ValidationError('Invalid media upload', details);
      }

      // Tenant-namespaced, collision-free key; keep the original extension.
      const ext = extname(filename).toLowerCase().slice(0, 12);
      const storageKey = `${tenantId}/${randomUUID()}${ext}`;
      await storage.put(storageKey, body, mimeType);

      const [row] = await db
        .insert(media)
        .values({
          tenantId,
          filename: filename.trim(),
          storageKey,
          mimeType,
          sizeBytes: body.length,
          uploadedByType: uploadedBy.type,
          uploadedById: uploadedBy.id,
        })
        .returning();
      return withUrl(row!);
    },

    async list(tenantId) {
      const rows = await db
        .select()
        .from(media)
        .where(eq(media.tenantId, tenantId))
        .orderBy(desc(media.createdAt));
      return rows.map(withUrl);
    },

    async getById(tenantId, id) {
      const [row] = await db
        .select()
        .from(media)
        .where(and(eq(media.id, id), eq(media.tenantId, tenantId)))
        .limit(1);
      return row ? withUrl(row) : undefined;
    },

    async remove(tenantId, id) {
      const [row] = await db
        .select()
        .from(media)
        .where(and(eq(media.id, id), eq(media.tenantId, tenantId)))
        .limit(1);
      if (!row) throw new NotFoundError('Media not found');
      // Remove bytes first; if storage delete fails we keep the row so the
      // object is never orphaned without a record pointing at it.
      await storage.remove(row.storageKey);
      await db.delete(media).where(eq(media.id, row.id));
    },
  };
}
