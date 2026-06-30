/**
 * Agent API key service.
 *
 * Keys are shown in plaintext exactly once at creation; only a salted hash is
 * stored. The plaintext format is `ak_<id>.<secret>` so we can look up the row
 * by id and verify the secret against the stored hash. The configured
 * `apiKeySalt` is mixed into the hash so a database leak alone cannot be used to
 * forge keys without the server secret.
 *
 * Scope is validated against the shared Agent allow-list — actions outside it
 * (modify_user/membership/order/payment) can never be stored on a key.
 */

import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { isValidAgentScope, isAgentAllowedAction } from '@agentcms/shared';
import type { Database } from '../db/client.js';
import { apiKeys, type ApiKey } from '../db/schema/index.js';

const KEY_PREFIX = 'ak_';

/** RFC-4122 UUID shape; guards DB lookups against malformed ids. */
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Hashes an API key secret with the server-wide salt. */
function hashKeySecret(secret: string, salt: string): string {
  return createHash('sha256').update(`${salt}:${secret}`).digest('hex');
}

/** Constant-time compare of two hex hash strings of equal length. */
function hashesEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/** Raised when a scope contains forbidden or unknown Agent actions. */
export class InvalidScopeError extends Error {
  constructor(readonly invalid: string[]) {
    super(`Scope contains disallowed actions: ${invalid.join(', ')}`);
    this.name = 'InvalidScopeError';
  }
}

export interface CreateApiKeyInput {
  tenantId: string;
  name: string;
  scope: string[];
  expiresAt?: Date | null;
}

export interface CreatedApiKey {
  /** The plaintext key — shown once, never persisted. */
  plaintext: string;
  record: Omit<ApiKey, 'keyHash'>;
}

export interface ApiKeyVerification {
  ok: boolean;
  key?: ApiKey;
  reason?: 'malformed' | 'not_found' | 'disabled' | 'expired';
}

function splitKey(presented: string): { id: string; secret: string } | null {
  if (!presented.startsWith(KEY_PREFIX)) return null;
  const rest = presented.slice(KEY_PREFIX.length);
  const dot = rest.indexOf('.');
  if (dot <= 0 || dot === rest.length - 1) return null;
  return { id: rest.slice(0, dot), secret: rest.slice(dot + 1) };
}

export interface ApiKeyService {
  create(input: CreateApiKeyInput): Promise<CreatedApiKey>;
  verify(presented: string, now?: Date): Promise<ApiKeyVerification>;
}

/** Builds the API key service bound to the database and key salt. */
export function createApiKeyService(options: {
  db: Database;
  salt: string;
  randomSecret?: () => string;
}): ApiKeyService {
  const { db, salt } = options;
  const randomSecret =
    options.randomSecret ?? (() => randomBytes(24).toString('hex'));

  return {
    async create(input) {
      // Reject forbidden/unknown scope before doing any work.
      if (!isValidAgentScope(input.scope)) {
        const invalid = input.scope.filter((a) => !isAgentAllowedAction(a));
        throw new InvalidScopeError(invalid);
      }

      const secret = randomSecret();
      const [row] = await db
        .insert(apiKeys)
        .values({
          tenantId: input.tenantId,
          name: input.name,
          keyHash: '', // placeholder; updated below once id is known
          scope: input.scope,
          enabled: true,
          expiresAt: input.expiresAt ?? null,
        })
        .returning();

      const created = row!;
      const keyHash = hashKeySecret(secret, salt);
      await db
        .update(apiKeys)
        .set({ keyHash })
        .where(eq(apiKeys.id, created.id));

      const plaintext = `${KEY_PREFIX}${created.id}.${secret}`;
      // Strip the hash from the returned record.
      const { keyHash: _omit, ...record } = { ...created, keyHash };
      void _omit;
      return { plaintext, record };
    },

    async verify(presented, now = new Date()) {
      const parts = splitKey(presented);
      if (!parts || !UUID_RE.test(parts.id)) {
        return { ok: false, reason: 'malformed' };
      }

      const [row] = await db
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.id, parts.id))
        .limit(1);
      if (!row || !hashesEqual(row.keyHash, hashKeySecret(parts.secret, salt))) {
        return { ok: false, reason: 'not_found' };
      }
      if (!row.enabled) return { ok: false, reason: 'disabled', key: row };
      if (row.expiresAt && row.expiresAt.getTime() <= now.getTime()) {
        return { ok: false, reason: 'expired', key: row };
      }

      // Best-effort last-used stamp; ignore failures.
      await db
        .update(apiKeys)
        .set({ lastUsedAt: now })
        .where(and(eq(apiKeys.id, row.id)));

      return { ok: true, key: row };
    },
  };
}

export { KEY_PREFIX };
