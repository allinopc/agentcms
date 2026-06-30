/**
 * Frontend-user verification token service (Phase 2).
 *
 * Issues and consumes single-use, time-bound tokens for email verification,
 * phone verification, and password reset. The plaintext token has the shape
 * `<rowId>.<secret>` (same shape as refresh tokens) so we can look up the row
 * by id and compare a salted hash of the secret — the plaintext is never
 * stored. Tokens are scoped to a tenant + type so a reset token can never be
 * consumed as an email-verification token.
 *
 * `consume` is fail-closed: an unknown id, hash mismatch, wrong tenant/type,
 * expired, or already-consumed token all yield a uniform `null` (the caller
 * maps that to a generic error, never revealing which check failed).
 */

import { randomBytes, createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { VerificationType } from '@agentcms/shared';
import type { Database } from '../db/client.js';
import {
  frontendUserVerifications,
  type FrontendUserVerification,
} from '../db/schema/index.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function hashSecret(secret: string, salt: string): string {
  return createHash('sha256').update(`${salt}:${secret}`).digest('hex');
}

export interface IssueTokenInput {
  tenantId: string;
  userId: string;
  type: VerificationType;
}

export interface IssuedToken {
  /** Plaintext token — delivered to the user once, never persisted. */
  token: string;
  expiresAt: Date;
}

export interface VerificationService {
  /** Issues a token and returns the one-time plaintext. */
  issueToken(input: IssueTokenInput): Promise<IssuedToken>;
  /**
   * Consumes a token of the given type within a tenant. Returns the row on
   * success (now marked consumed) or null on any failure.
   */
  consumeToken(
    tenantId: string,
    type: VerificationType,
    presented: string,
  ): Promise<FrontendUserVerification | null>;
}

export function createVerificationService(options: {
  db: Database;
  salt: string;
  ttlSeconds: number;
  now?: () => Date;
  randomSecret?: () => string;
}): VerificationService {
  const { db, salt, ttlSeconds } = options;
  const now = options.now ?? (() => new Date());
  const randomSecret =
    options.randomSecret ?? (() => randomBytes(32).toString('hex'));

  function splitToken(
    presented: string,
  ): { id: string; secret: string } | null {
    const dot = presented.indexOf('.');
    if (dot <= 0 || dot === presented.length - 1) return null;
    return { id: presented.slice(0, dot), secret: presented.slice(dot + 1) };
  }

  return {
    async issueToken(input) {
      const secret = randomSecret();
      const expiresAt = new Date(now().getTime() + ttlSeconds * 1000);
      const [row] = await db
        .insert(frontendUserVerifications)
        .values({
          tenantId: input.tenantId,
          userId: input.userId,
          type: input.type,
          tokenHash: hashSecret(secret, salt),
          expiresAt,
        })
        .returning({ id: frontendUserVerifications.id });
      return { token: `${row!.id}.${secret}`, expiresAt };
    },

    async consumeToken(tenantId, type, presented) {
      const parts = splitToken(presented);
      if (!parts || !UUID_RE.test(parts.id)) return null;

      const [row] = await db
        .select()
        .from(frontendUserVerifications)
        .where(
          and(
            eq(frontendUserVerifications.id, parts.id),
            eq(frontendUserVerifications.tenantId, tenantId),
            eq(frontendUserVerifications.type, type),
          ),
        )
        .limit(1);

      if (!row) return null;
      if (row.tokenHash !== hashSecret(parts.secret, salt)) return null;
      if (row.consumedAt !== null) return null;
      if (row.expiresAt.getTime() <= now().getTime()) return null;

      // Single-use: mark consumed, scoped to the row + tenant.
      const [updated] = await db
        .update(frontendUserVerifications)
        .set({ consumedAt: now() })
        .where(
          and(
            eq(frontendUserVerifications.id, row.id),
            eq(frontendUserVerifications.tenantId, tenantId),
          ),
        )
        .returning();
      return updated ?? null;
    },
  };
}
