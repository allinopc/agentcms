/**
 * Secret crypto round-trip tests (AES-256-GCM).
 */

import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import {
  parseEncryptionKey,
  encryptSecret,
  decryptSecret,
} from './secret-crypto.js';

const key = randomBytes(32);

describe('parseEncryptionKey', () => {
  it('accepts a 64-char hex key', () => {
    const hex = randomBytes(32).toString('hex');
    expect(parseEncryptionKey(hex)).toHaveLength(32);
  });

  it('accepts a base64-encoded 32-byte key', () => {
    const b64 = randomBytes(32).toString('base64');
    expect(parseEncryptionKey(b64)).toHaveLength(32);
  });

  it('rejects a key of the wrong length', () => {
    expect(() => parseEncryptionKey('tooshort')).toThrow();
  });
});

describe('encryptSecret / decryptSecret', () => {
  it('round-trips a secret', () => {
    const secret = 'MIIEvQIBADANBgkqh-private-key-body';
    const enc = encryptSecret(secret, key);
    expect(enc.startsWith('v1:')).toBe(true);
    expect(enc).not.toContain(secret); // ciphertext, not plaintext
    expect(decryptSecret(enc, key)).toBe(secret);
  });

  it('produces a different ciphertext each time (random IV)', () => {
    const a = encryptSecret('same', key);
    const b = encryptSecret('same', key);
    expect(a).not.toBe(b);
    expect(decryptSecret(a, key)).toBe('same');
    expect(decryptSecret(b, key)).toBe('same');
  });

  it('fails to decrypt with the wrong key', () => {
    const enc = encryptSecret('secret', key);
    expect(() => decryptSecret(enc, randomBytes(32))).toThrow();
  });

  it('fails to decrypt a tampered payload', () => {
    const enc = encryptSecret('secret', key);
    const tampered = enc.slice(0, -4) + 'AAAA';
    expect(() => decryptSecret(tampered, key)).toThrow();
  });

  it('rejects a malformed payload', () => {
    expect(() => decryptSecret('not-a-valid-payload', key)).toThrow();
  });
});
