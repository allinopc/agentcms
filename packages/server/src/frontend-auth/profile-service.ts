/**
 * Frontend-user profile service (Phase 2).
 *
 * Self-service profile read + update for a logged-in site user. `nickname` and
 * `avatar` are free-form. Changing `email` or `phone` re-checks tenant-scoped
 * uniqueness and resets the account to `pending_verification` (the caller
 * re-issues a verification token), because the new contact is unproven.
 */

import { and, eq, or, ne } from 'drizzle-orm';
import {
  UserStatus,
  isValidEmail,
  isValidPhone,
  VerificationType,
} from '@agentcms/shared';
import type { Database } from '../db/client.js';
import { frontendUsers, type FrontendUser } from '../db/schema/index.js';
import { ConflictError, ValidationError } from '../errors/app-error.js';

/** Public-safe view of a frontend user (never includes the password hash). */
export interface FrontendUserProfile {
  id: string;
  email: string | null;
  phone: string | null;
  username: string | null;
  nickname: string | null;
  avatar: string | null;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export function toProfile(user: FrontendUser): FrontendUserProfile {
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    username: user.username,
    nickname: user.nickname,
    avatar: user.avatar,
    status: user.status,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
  };
}

export interface UpdateProfileInput {
  nickname?: string | null;
  avatar?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface UpdateProfileResult {
  user: FrontendUser;
  /** Which contact, if any, now needs re-verification. */
  reverify:
    | typeof VerificationType.EmailVerify
    | typeof VerificationType.PhoneVerify
    | null;
}

/** Fetches a user by id within a tenant, or undefined when not found. */
export async function getFrontendUser(
  db: Database,
  tenantId: string,
  userId: string,
): Promise<FrontendUser | undefined> {
  const [row] = await db
    .select()
    .from(frontendUsers)
    .where(
      and(eq(frontendUsers.id, userId), eq(frontendUsers.tenantId, tenantId)),
    )
    .limit(1);
  return row;
}

/**
 * Updates a user's profile. Contact changes (email/phone) re-check uniqueness
 * within the tenant and flip the account back to pending_verification.
 */
export async function updateFrontendUserProfile(
  db: Database,
  tenantId: string,
  userId: string,
  input: UpdateProfileInput,
): Promise<UpdateProfileResult> {
  const current = await getFrontendUser(db, tenantId, userId);
  if (!current) {
    throw new ValidationError('User not found', { user: ['not_found'] });
  }

  const updates: Partial<typeof frontendUsers.$inferInsert> = {};
  let reverify: UpdateProfileResult['reverify'] = null;

  if (input.nickname !== undefined) {
    updates.nickname = input.nickname?.trim() || null;
  }
  if (input.avatar !== undefined) {
    updates.avatar = input.avatar?.trim() || null;
  }

  const newEmail =
    input.email !== undefined ? input.email?.trim() || null : undefined;
  const newPhone =
    input.phone !== undefined ? input.phone?.trim() || null : undefined;

  if (newEmail !== undefined && newEmail !== current.email) {
    if (newEmail && !isValidEmail(newEmail)) {
      throw new ValidationError('Invalid email', { email: ['invalid_format'] });
    }
    updates.email = newEmail;
    if (newEmail) reverify = VerificationType.EmailVerify;
  }
  if (newPhone !== undefined && newPhone !== current.phone) {
    if (newPhone && !isValidPhone(newPhone)) {
      throw new ValidationError('Invalid phone', { phone: ['invalid_format'] });
    }
    updates.phone = newPhone;
    // Phone re-verify only matters when email isn't already triggering one.
    if (newPhone && reverify === null) reverify = VerificationType.PhoneVerify;
  }

  // A proven contact changed → the account must re-verify.
  if (reverify !== null) {
    updates.status = UserStatus.PendingVerification;
  }

  if (Object.keys(updates).length === 0) {
    return { user: current, reverify: null };
  }

  // Tenant-scoped uniqueness for any changed identifier (excluding self).
  const clashConds = [];
  if (updates.email) clashConds.push(eq(frontendUsers.email, updates.email));
  if (updates.phone) clashConds.push(eq(frontendUsers.phone, updates.phone));
  if (clashConds.length > 0) {
    const clash = await db
      .select({ id: frontendUsers.id })
      .from(frontendUsers)
      .where(
        and(
          eq(frontendUsers.tenantId, tenantId),
          ne(frontendUsers.id, userId),
          or(...clashConds),
        ),
      )
      .limit(1);
    if (clash.length > 0) {
      throw new ConflictError(
        'This email or phone is already in use on this site',
      );
    }
  }

  const [updated] = await db
    .update(frontendUsers)
    .set(updates)
    .where(
      and(eq(frontendUsers.id, userId), eq(frontendUsers.tenantId, tenantId)),
    )
    .returning();
  return { user: updated!, reverify };
}
