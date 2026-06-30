/**
 * Refresh-token service — one-time rotation with reuse detection.
 *
 * Security model:
 *  - The plaintext refresh token is `<id>.<secret>`; only a hash of the secret
 *    is stored, so a database leak does not expose usable tokens.
 *  - Each refresh consumes the presented token (marks it revoked) and issues a
 *    new one in the same `family_id` (rotation chain).
 *  - Reuse detection: if a token that is already revoked is presented again, the
 *    entire family is revoked — a stolen-and-replayed token cannot outlive its
 *    legitimate rotation.
 *  - Force logout: delete all tokens for a user.
 *
 * The token id lets us look up the row without a table scan and bind the secret
 * to a specific record.
 */

import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import {
  adminRefreshTokens,
  frontendUserRefreshTokens,
} from '../db/schema/index.js';

/**
 * The two refresh-token tables share an identical column shape, so one service
 * implementation serves both. `RefreshTokenTable` is the structural type of
 * either table.
 */
type RefreshTokenTable =
  | typeof adminRefreshTokens
  | typeof frontendUserRefreshTokens;

/** Hashes a refresh-token secret for storage/comparison. */
function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

/** Constant-time compare of two equal-length hex hash strings. */
function hashesEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/** RFC-4122 UUID shape; guards DB lookups against malformed ids. */
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface IssuedRefreshToken {
  /** Plaintext token to hand to the client: `<id>.<secret>`. */
  token: string;
  familyId: string;
  expiresAt: Date;
}

export interface RefreshRotationResult {
  userId: string;
  issued: IssuedRefreshToken;
}

/** Raised when a refresh token is invalid, expired, or reused. */
export class RefreshTokenError extends Error {
  constructor(
    message: string,
    readonly reason:
      | 'malformed'
      | 'not_found'
      | 'expired'
      | 'revoked_reuse'
      | 'unknown',
  ) {
    super(message);
    this.name = 'RefreshTokenError';
  }
}

export interface RefreshTokenService {
  /** Issues the first refresh token for a user (new family). */
  issueForUser(userId: string): Promise<IssuedRefreshToken>;
  /** Consumes a presented token and rotates to a new one. */
  rotate(presentedToken: string): Promise<RefreshRotationResult>;
  /** Revokes every refresh token for a user (force logout). */
  revokeAllForUser(userId: string): Promise<void>;
}

function splitToken(presented: string): { id: string; secret: string } | null {
  const dot = presented.indexOf('.');
  if (dot <= 0 || dot === presented.length - 1) return null;
  return {
    id: presented.slice(0, dot),
    secret: presented.slice(dot + 1),
  };
}

/**
 * Builds a refresh-token service.
 *
 * `now`/`randomId`/`randomSecret` are injectable for deterministic tests.
 */
export function createRefreshTokenService(options: {
  db: Database;
  ttlSeconds: number;
  now?: () => Date;
  randomSecret?: () => string;
  /** Which refresh-token table to operate on. Defaults to admin tokens. */
  table?: RefreshTokenTable;
}): RefreshTokenService {
  const db = options.db;
  const table = options.table ?? adminRefreshTokens;
  const now = options.now ?? (() => new Date());
  const randomSecret =
    options.randomSecret ?? (() => randomBytes(32).toString('hex'));

  async function persist(
    userId: string,
    familyId: string,
  ): Promise<IssuedRefreshToken> {
    const secret = randomSecret();
    const expiresAt = new Date(now().getTime() + options.ttlSeconds * 1000);
    const [row] = await db
      .insert(table)
      .values({
        userId,
        tokenHash: hashSecret(secret),
        familyId,
        expiresAt,
      })
      .returning({ id: table.id });
    return { token: `${row!.id}.${secret}`, familyId, expiresAt };
  }

  return {
    async issueForUser(userId) {
      // crypto.randomUUID is available globally in Node.
      const familyId = crypto.randomUUID();
      return persist(userId, familyId);
    },

    async revokeAllForUser(userId) {
      await db.delete(table).where(eq(table.userId, userId));
    },

    async rotate(presentedToken) {
      const parts = splitToken(presentedToken);
      if (!parts || !UUID_RE.test(parts.id)) {
        throw new RefreshTokenError('Malformed refresh token', 'malformed');
      }

      const [row] = await db
        .select()
        .from(table)
        .where(eq(table.id, parts.id))
        .limit(1);

      if (!row || !hashesEqual(row.tokenHash, hashSecret(parts.secret))) {
        throw new RefreshTokenError('Refresh token not found', 'not_found');
      }

      // Reuse detection: presenting an already-revoked token means the chain
      // may be compromised — revoke the whole family.
      if (row.revokedAt !== null) {
        await db.delete(table).where(eq(table.familyId, row.familyId));
        throw new RefreshTokenError(
          'Refresh token reuse detected; family revoked',
          'revoked_reuse',
        );
      }

      if (row.expiresAt.getTime() <= now().getTime()) {
        throw new RefreshTokenError('Refresh token expired', 'expired');
      }

      // Consume the presented token atomically: the `isNull(revokedAt)`
      // predicate + returning() make this a compare-and-swap. Two concurrent
      // refreshes presenting the same live token both pass the read above, but
      // only one UPDATE matches the not-yet-revoked row; the loser gets no row
      // back. A loser means the token was already consumed between our read and
      // write — i.e. a double-spend of a one-time token — so we treat it as
      // reuse and revoke the whole family rather than minting a second live
      // token.
      const [consumed] = await db
        .update(table)
        .set({ revokedAt: now() })
        .where(
          and(
            eq(table.id, row.id),
            eq(table.userId, row.userId),
            isNull(table.revokedAt),
          ),
        )
        .returning({ id: table.id });

      if (!consumed) {
        await db.delete(table).where(eq(table.familyId, row.familyId));
        throw new RefreshTokenError(
          'Refresh token reuse detected; family revoked',
          'revoked_reuse',
        );
      }

      const issued = await persist(row.userId, row.familyId);
      return { userId: row.userId, issued };
    },
  };
}
