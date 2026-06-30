/**
 * Frontend-user registration service (Phase 2).
 *
 * Creates a site user from a validated registration payload. Identifiers
 * (email / phone / username) are unique per tenant — the same email may exist
 * on different sites. New users start in `pending_verification`; the caller
 * issues a verification token and delivers it via the Notifier.
 *
 * Uniqueness is enforced with a pre-check plus a unique-violation safety net so
 * a race still yields a clean 409 rather than a 500.
 */

import { and, eq, or } from 'drizzle-orm';
import {
  validateRegistration,
  UserStatus,
  type RegistrationInput,
} from '@agentcms/shared';
import type { Database } from '../db/client.js';
import { frontendUsers, type FrontendUser } from '../db/schema/index.js';
import { ConflictError, ValidationError } from '../errors/app-error.js';
import { hashPassword } from '../auth/password.js';

export interface RegisterFrontendUserInput {
  tenantId: string;
  email?: string | null;
  phone?: string | null;
  username?: string | null;
  password: string;
  nickname?: string | null;
}

/** Narrow check for a Postgres unique-constraint violation (SQLSTATE 23505). */
function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  );
}

/**
 * Registers a frontend user on a site. Returns the created row (no password
 * hash should be surfaced to clients — callers serialize a safe subset).
 */
export async function registerFrontendUser(
  db: Database,
  input: RegisterFrontendUserInput,
): Promise<FrontendUser> {
  const payload: RegistrationInput = {
    email: input.email,
    phone: input.phone,
    username: input.username,
    password: input.password,
    nickname: input.nickname,
  };
  const result = validateRegistration(payload);
  if (!result.ok) {
    throw new ValidationError('Invalid registration payload', result.errors);
  }

  const email = input.email?.trim() || null;
  const phone = input.phone?.trim() || null;
  const username = input.username?.trim() || null;
  const nickname = input.nickname?.trim() || null;

  // Pre-check tenant-scoped uniqueness across the provided identifiers.
  const identifierConds = [];
  if (email) identifierConds.push(eq(frontendUsers.email, email));
  if (phone) identifierConds.push(eq(frontendUsers.phone, phone));
  if (username) identifierConds.push(eq(frontendUsers.username, username));
  if (identifierConds.length > 0) {
    const clash = await db
      .select({ id: frontendUsers.id })
      .from(frontendUsers)
      .where(
        and(eq(frontendUsers.tenantId, input.tenantId), or(...identifierConds)),
      )
      .limit(1);
    if (clash.length > 0) {
      throw new ConflictError(
        'A user with this email, phone, or username already exists on this site',
      );
    }
  }

  const passwordHash = await hashPassword(input.password);
  try {
    const [row] = await db
      .insert(frontendUsers)
      .values({
        tenantId: input.tenantId,
        email,
        phone,
        username,
        nickname,
        passwordHash,
        status: UserStatus.PendingVerification,
      })
      .returning();
    return row!;
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ConflictError(
        'A user with this email, phone, or username already exists on this site',
      );
    }
    throw err;
  }
}
