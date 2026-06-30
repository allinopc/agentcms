/**
 * Password hashing using Node's built-in scrypt.
 *
 * Format: `scrypt$<N>$<saltHex>$<hashHex>`. A random per-password salt means the
 * same password hashes differently each time. No external dependency. The cost
 * parameter is embedded so it can be tuned later without breaking old hashes.
 *
 * This is the single password primitive used by seeds, admin auth, and frontend
 * auth.
 */

import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

/** Promise wrapper around scrypt that preserves the cost-parameter option. */
function scryptAsync(
  password: string,
  salt: Buffer,
  keyLen: number,
  cost: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLen, { N: cost }, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

/** scrypt cost factor (N). Higher = slower = more resistant to brute force. */
const COST = 16384;
const KEY_LEN = 64;
const SALT_LEN = 16;

/** Hashes a plaintext password into a self-describing string. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LEN);
  const derived = await scryptAsync(password, salt, KEY_LEN, COST);
  return `scrypt$${COST}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

/** Verifies a plaintext password against a stored hash. Constant-time compare. */
export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'scrypt') return false;
  const cost = Number(parts[1]);
  const salt = Buffer.from(parts[2] ?? '', 'hex');
  const expected = Buffer.from(parts[3] ?? '', 'hex');
  if (!Number.isInteger(cost) || salt.length === 0 || expected.length === 0) {
    return false;
  }
  const derived = await scryptAsync(password, salt, expected.length, cost);
  return (
    derived.length === expected.length && timingSafeEqual(derived, expected)
  );
}
