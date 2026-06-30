/**
 * Storage provider abstraction (Phase 5).
 *
 * Media bytes live behind a small interface so the upload service never touches
 * a concrete backend. The local-disk provider is the only implementation for
 * now (dev/test); an R2 (S3-compatible) provider can be added later by
 * implementing the same interface — no service change needed.
 *
 * The storage key is the canonical id of the stored object. `publicUrl` maps a
 * key to a URL the frontend can fetch; for the local provider that is a path
 * served by the app, for R2 it would be the bucket's public domain.
 */

import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

export interface StorageProvider {
  /** Persists bytes under the given key. */
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** Removes the object; a missing object is not an error. */
  remove(key: string): Promise<void>;
  /** Returns a URL the frontend can use to fetch the object. */
  publicUrl(key: string): string;
}

export interface LocalStorageOptions {
  /** Directory where files are written (created on demand). */
  baseDir: string;
  /** URL prefix the app serves `baseDir` under, e.g. "/media". */
  publicPrefix: string;
}

/** Disk-backed provider: writes to `baseDir`, serves under `publicPrefix`. */
export function createLocalStorageProvider(
  options: LocalStorageOptions,
): StorageProvider {
  const baseDir = resolve(options.baseDir);
  const prefix = options.publicPrefix.replace(/\/+$/, '');

  // Reject keys that escape baseDir (path traversal). Keys are generated
  // server-side, but storage is a trust boundary regardless.
  function pathFor(key: string): string {
    const full = resolve(baseDir, key);
    if (full !== baseDir && !full.startsWith(baseDir + sep)) {
      throw new Error('Invalid storage key');
    }
    return full;
  }

  return {
    async put(key, body) {
      const full = pathFor(key);
      await mkdir(dirname(full), { recursive: true });
      await writeFile(full, body);
    },
    async remove(key) {
      try {
        await unlink(pathFor(key));
      } catch (err) {
        if ((err as { code?: string }).code !== 'ENOENT') throw err;
      }
    },
    publicUrl(key) {
      return `${prefix}/${key}`;
    },
  };
}
