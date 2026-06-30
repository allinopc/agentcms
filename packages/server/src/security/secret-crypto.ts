/**
 * Symmetric encryption for secrets at rest (AES-256-GCM).
 *
 * Used to encrypt sensitive third-party credentials (e.g. payment provider
 * private keys) before storing them in the database. The key comes from
 * `APP_ENCRYPTION_KEY` (32 bytes, hex or base64) via config — never hardcoded.
 *
 * Format of an encrypted value: `v1:<iv_b64>:<tag_b64>:<ciphertext_b64>`.
 * The version prefix lets us rotate the scheme later without ambiguity.
 */

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from 'node:crypto';

const ALGO = 'aes-256-gcm';
const IV_BYTES = 12; // GCM standard nonce length
const PREFIX = 'v1';

/** Parses a 32-byte key from a hex or base64 string. Throws if wrong length. */
export function parseEncryptionKey(raw: string): Buffer {
  const trimmed = raw.trim();
  // Try hex first (64 chars), then base64.
  let key: Buffer | null = null;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    key = Buffer.from(trimmed, 'hex');
  } else {
    const b = Buffer.from(trimmed, 'base64');
    if (b.length === 32) key = b;
  }
  if (!key || key.length !== 32) {
    throw new Error(
      'APP_ENCRYPTION_KEY must be 32 bytes (64 hex chars or base64-encoded)',
    );
  }
  return key;
}

/** Encrypts plaintext, returning the versioned `v1:iv:tag:ct` string. */
export function encryptSecret(plaintext: string, key: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGO, key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    PREFIX,
    iv.toString('base64'),
    tag.toString('base64'),
    ct.toString('base64'),
  ].join(':');
}

/**
 * Decrypts a value produced by `encryptSecret`. Throws on a malformed payload
 * or a failed authentication tag (tampering / wrong key).
 */
export function decryptSecret(payload: string, key: Buffer): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new Error('Malformed encrypted payload');
  }
  const [, ivB64, tagB64, ctB64] = parts;
  const iv = Buffer.from(ivB64!, 'base64');
  const tag = Buffer.from(tagB64!, 'base64');
  const ct = Buffer.from(ctB64!, 'base64');
  const decipher = createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString(
    'utf8',
  );
}
