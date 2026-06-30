/**
 * Public account self-service routes (Phase 2).
 *
 * Mounted at `/api/public/account`. Every route requires a logged-in frontend
 * user (require-frontend-auth, which re-reads live status). Covers profile
 * read/update, password change, and logout (refresh-token revocation).
 *
 * - GET   /me              — current profile (no password hash)
 * - PATCH /me              — update nickname/avatar/email/phone
 * - POST  /change-password — { oldPassword, newPassword }
 * - POST  /logout          — revoke all refresh tokens for the user
 */

import { Hono } from 'hono';
import {
  apiSuccess,
  isStrongPassword,
  VerificationType,
} from '@agentcms/shared';
import { eq } from 'drizzle-orm';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { UnauthorizedError, ValidationError } from '../../errors/app-error.js';
import { requireFrontendAuth } from '../../middleware/require-frontend-auth.js';
import { hashPassword, verifyPassword } from '../../auth/password.js';
import { deliverBestEffort } from '../../notifications/notifier.js';
import { frontendUsers } from '../../db/schema/index.js';
import {
  getFrontendUser,
  updateFrontendUserProfile,
  toProfile,
} from '../../frontend-auth/profile-service.js';

function ctx(c: { get: (k: 'frontendUser') => unknown }): {
  userId: string;
  tenantId: string;
} {
  const user = c.get('frontendUser') as {
    userId: string;
    tenantId: string;
  } | null;
  if (!user) throw new UnauthorizedError('Not authenticated');
  return user;
}

export function createPublicAccountRoutes(
  services: Services,
): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db, accessTokens, frontendRefreshTokens, verifications } =
    services;

  router.use('*', requireFrontendAuth(accessTokens, db));

  router.get('/me', async (c) => {
    const { userId, tenantId } = ctx(c);
    const user = await getFrontendUser(db, tenantId, userId);
    if (!user) throw new UnauthorizedError('Account is not active');
    return c.json(apiSuccess(toProfile(user)));
  });

  router.patch('/me', async (c) => {
    const { userId, tenantId } = ctx(c);
    const body = (await c.req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const str = (v: unknown) => (typeof v === 'string' ? v : undefined);

    const { user, reverify } = await updateFrontendUserProfile(
      db,
      tenantId,
      userId,
      {
        nickname: 'nickname' in body ? (str(body.nickname) ?? null) : undefined,
        avatar: 'avatar' in body ? (str(body.avatar) ?? null) : undefined,
        email: 'email' in body ? (str(body.email) ?? null) : undefined,
        phone: 'phone' in body ? (str(body.phone) ?? null) : undefined,
      },
    );

    // A changed proven contact requires re-verification — issue + deliver.
    // Delivery is best-effort: the profile change (including the flip to
    // pending_verification) is already committed, so a send failure must not
    // 500 and lock the user out — they can re-request verification. Log + go on.
    const notify = await services.resolveNotifier(tenantId);
    const logger = c.get('logger');
    if (reverify === VerificationType.EmailVerify && user.email) {
      const issued = await verifications.issueToken({
        tenantId,
        userId,
        type: VerificationType.EmailVerify,
      });
      await deliverBestEffort(
        () =>
          notify.sendEmail({
            to: user.email!,
            subject: 'Verify your new email',
            body: `Your verification token: ${issued.token}`,
          }),
        (err) =>
          logger?.error({ err, userId }, 'failed to send re-verification email'),
      );
    } else if (reverify === VerificationType.PhoneVerify && user.phone) {
      const issued = await verifications.issueToken({
        tenantId,
        userId,
        type: VerificationType.PhoneVerify,
      });
      await deliverBestEffort(
        () =>
          notify.sendSms({
            to: user.phone!,
            body: `Your verification code token: ${issued.token}`,
          }),
        (err) =>
          logger?.error({ err, userId }, 'failed to send re-verification sms'),
      );
    }

    return c.json(apiSuccess(toProfile(user)));
  });

  router.post('/change-password', async (c) => {
    const { userId, tenantId } = ctx(c);
    const body = (await c.req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const oldPassword =
      typeof body.oldPassword === 'string' ? body.oldPassword : '';
    const newPassword =
      typeof body.newPassword === 'string' ? body.newPassword : '';
    if (!oldPassword || !newPassword) {
      throw new ValidationError('oldPassword and newPassword are required', {
        oldPassword: oldPassword ? [] : ['required'],
        newPassword: newPassword ? [] : ['required'],
      });
    }
    if (!isStrongPassword(newPassword)) {
      throw new ValidationError('newPassword is too weak', {
        newPassword: ['too_weak'],
      });
    }

    const user = await getFrontendUser(db, tenantId, userId);
    if (!user) throw new UnauthorizedError('Account is not active');

    const ok = await verifyPassword(oldPassword, user.passwordHash);
    if (!ok) {
      throw new UnauthorizedError('Current password is incorrect');
    }

    await db
      .update(frontendUsers)
      .set({ passwordHash: await hashPassword(newPassword) })
      .where(eq(frontendUsers.id, userId));

    // Force re-login everywhere after a password change.
    await frontendRefreshTokens.revokeAllForUser(userId);

    return c.json(apiSuccess({ changed: true }));
  });

  router.post('/logout', async (c) => {
    const { userId } = ctx(c);
    await frontendRefreshTokens.revokeAllForUser(userId);
    return c.json(apiSuccess({ loggedOut: true }));
  });

  return router;
}
