/**
 * Session revocation — instant access-token invalidation.
 *
 * Access tokens are short-lived and stateless, so a logout or account ban does
 * not, by itself, stop an already-issued token until it expires. This closes
 * that window with a per-user revocation epoch: `revokeUser` stamps "now", and
 * any token whose `iat` predates the epoch is treated as revoked.
 *
 * Per-user (not per-token) on purpose — it matches the existing "revoke all
 * refresh tokens for the user" logout semantics and covers bans in one stamp.
 * The stamp auto-expires after the access-token TTL: once every token issued
 * before the epoch has expired on its own, the entry is dead weight.
 */

export interface SessionRevocation {
  /** Stamps the user's revocation epoch to now; older tokens become invalid. */
  revokeUser(actorId: string): Promise<void>;
  /** True when a token issued at `issuedAtSeconds` predates the epoch. */
  isRevoked(actorId: string, issuedAtSeconds: number): Promise<boolean>;
}

const KEY_PREFIX = 'revoked:session:';

/** Minimal subset of ioredis used here; keeps this file client-agnostic. */
export interface RevocationRedis {
  set(key: string, value: string, mode: 'EX', ttlSeconds: number): Promise<unknown>;
  get(key: string): Promise<string | null>;
}

export interface RevocationOptions {
  /** Epoch entries expire after this many seconds (use the access-token TTL). */
  ttlSeconds: number;
  /** Injectable clock (seconds since epoch). */
  now?: () => number;
}

/**
 * In-memory revocation store (dev/test). Lost on restart — fine because every
 * stamped token has expired by then anyway (TTL == access-token TTL).
 */
export function createInMemoryRevocation(
  options: RevocationOptions,
): SessionRevocation {
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));
  const epochs = new Map<string, number>();
  return {
    async revokeUser(actorId) {
      epochs.set(actorId, now());
    },
    async isRevoked(actorId, issuedAtSeconds) {
      const epoch = epochs.get(actorId);
      if (epoch === undefined) return false;
      // Drop expired stamps lazily so the map cannot grow unbounded.
      if (epoch + options.ttlSeconds <= now()) {
        epochs.delete(actorId);
        return false;
      }
      return issuedAtSeconds < epoch;
    },
  };
}

/** Redis-backed revocation store (production, multi-instance). */
export function createRedisRevocation(
  redis: RevocationRedis,
  options: RevocationOptions,
): SessionRevocation {
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));
  return {
    async revokeUser(actorId) {
      await redis.set(
        `${KEY_PREFIX}${actorId}`,
        String(now()),
        'EX',
        options.ttlSeconds,
      );
    },
    async isRevoked(actorId, issuedAtSeconds) {
      const value = await redis.get(`${KEY_PREFIX}${actorId}`);
      if (value === null) return false;
      const epoch = Number(value);
      if (!Number.isFinite(epoch)) return false;
      return issuedAtSeconds < epoch;
    },
  };
}
