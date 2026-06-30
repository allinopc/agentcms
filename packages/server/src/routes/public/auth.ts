/**
 * Public (frontend user) authentication routes.
 *
 * Phase-2 scope: registration, email/phone verification, login, refresh,
 * forgot/reset password. Frontend users are tenant-scoped, so the caller names
 * the site by slug; the login identifier may be the user's email, phone, or
 * username.
 *
 * - POST /register        — { site, email?, phone?, username?, password, nickname? }
 * - POST /verify          — { site, token } → activates a pending account
 * - POST /login           — { site, identifier, password } → access + refresh tokens
 * - POST /refresh         — { refreshToken } → rotated access + refresh tokens
 * - POST /forgot-password — { site, identifier } → always 200 (anti-enumeration)
 * - POST /reset-password  — { site, token, newPassword }
 *
 * Login returns a uniform error for unknown identifier and wrong password to
 * avoid leaking which accounts exist; forgot-password likewise always succeeds.
 */

import { Hono } from 'hono';
import {
  apiSuccess,
  ActorType,
  UserStatus,
  VerificationType,
  isStrongPassword,
} from '@agentcms/shared';
import { eq } from 'drizzle-orm';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { UnauthorizedError, ValidationError } from '../../errors/app-error.js';
import { hashPassword, verifyPassword } from '../../auth/password.js';
import { RefreshTokenError } from '../../auth/refresh-token.js';
import {
  findFrontendUserByIdentifier,
  findFrontendUserById,
} from '../../frontend-auth/frontend-identity.js';
import { registerFrontendUser } from '../../frontend-auth/registration-service.js';
import { deliverBestEffort } from '../../notifications/notifier.js';
import { tenants, frontendUsers } from '../../db/schema/index.js';

interface LoginBody {
  site?: unknown;
  identifier?: unknown;
  password?: unknown;
}

interface RefreshBody {
  refreshToken?: unknown;
}

/** Resolves a tenant id from a site slug, or throws 400 when unknown. */
async function resolveSiteId(
  services: Services,
  slug: string,
): Promise<string> {
  const [site] = await services.db
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.slug, slug))
    .limit(1);
  if (!site) {
    throw new ValidationError('Unknown site', { site: ['not_found'] });
  }
  return site.id;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

export function createPublicAuthRoutes(services: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const {
    db,
    accessTokens,
    frontendRefreshTokens,
    verifications,
    sessionRevocation,
  } = services;

  router.post('/register', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const site = str(body.site);
    if (!site) {
      throw new ValidationError('site is required', { site: ['required'] });
    }
    const tenantId = await resolveSiteId(services, site);

    const user = await registerFrontendUser(db, {
      tenantId,
      email: str(body.email) || null,
      phone: str(body.phone) || null,
      username: str(body.username) || null,
      password: typeof body.password === 'string' ? body.password : '',
      nickname: str(body.nickname) || null,
    });

    // Issue a verification token for the user's primary contact and deliver it
    // via the tenant's notifier (per-site SMTP, else console fallback). Email
    // takes precedence over phone. Delivery is best-effort: the user row + token
    // are already committed, so a send failure must not 500 (that would leave a
    // half-created account the caller can't retry into). We log and return 201;
    // the user can re-request verification.
    const notify = await services.resolveNotifier(tenantId);
    const logger = c.get('logger');
    if (user.email) {
      const issued = await verifications.issueToken({
        tenantId,
        userId: user.id,
        type: VerificationType.EmailVerify,
      });
      await deliverBestEffort(
        () =>
          notify.sendEmail({
            to: user.email!,
            subject: 'Verify your account',
            body: `Your verification token: ${issued.token}`,
          }),
        (err) =>
          logger?.error(
            { err, userId: user.id },
            'failed to send verification email',
          ),
      );
    } else if (user.phone) {
      const issued = await verifications.issueToken({
        tenantId,
        userId: user.id,
        type: VerificationType.PhoneVerify,
      });
      await deliverBestEffort(
        () =>
          notify.sendSms({
            to: user.phone!,
            body: `Your verification code token: ${issued.token}`,
          }),
        (err) =>
          logger?.error(
            { err, userId: user.id },
            'failed to send verification sms',
          ),
      );
    }

    return c.json(
      apiSuccess({
        id: user.id,
        status: user.status,
        email: user.email,
        phone: user.phone,
        username: user.username,
        nickname: user.nickname,
      }),
      201,
    );
  });

  router.post('/verify', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const site = str(body.site);
    const token = str(body.token);
    if (!site || !token) {
      throw new ValidationError('site and token are required', {
        site: site ? [] : ['required'],
        token: token ? [] : ['required'],
      });
    }
    const tenantId = await resolveSiteId(services, site);

    // Try email then phone verification (a row matches at most one type).
    const consumed =
      (await verifications.consumeToken(
        tenantId,
        VerificationType.EmailVerify,
        token,
      )) ??
      (await verifications.consumeToken(
        tenantId,
        VerificationType.PhoneVerify,
        token,
      ));
    if (!consumed) {
      throw new UnauthorizedError('Invalid or expired verification token');
    }

    await db
      .update(frontendUsers)
      .set({ status: UserStatus.Active })
      .where(eq(frontendUsers.id, consumed.userId));

    return c.json(apiSuccess({ verified: true }));
  });

  router.post('/login', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as LoginBody;
    const site = typeof body.site === 'string' ? body.site.trim() : '';
    const identifier =
      typeof body.identifier === 'string' ? body.identifier.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!site || !identifier || !password) {
      throw new ValidationError('site, identifier and password are required', {
        site: site ? [] : ['required'],
        identifier: identifier ? [] : ['required'],
        password: password ? [] : ['required'],
      });
    }

    const tenantId = await resolveSiteId(services, site);
    const invalid = new UnauthorizedError('Invalid credentials');

    const user = await findFrontendUserByIdentifier(db, tenantId, identifier);
    if (!user) {
      // Dummy verify to reduce timing signal, then fail uniformly.
      await verifyPassword(password, 'scrypt$16384$00$00');
      throw invalid;
    }
    const ok = await verifyPassword(password, user.passwordHash);
    if (!ok) throw invalid;
    if (user.status !== UserStatus.Active) {
      throw new UnauthorizedError('Account is not active');
    }

    const accessToken = await accessTokens.issue({
      actorId: user.id,
      actorType: ActorType.FrontendUser,
      tenantId: user.tenantId,
      permissions: [],
    });
    const refresh = await frontendRefreshTokens.issueForUser(user.id);

    return c.json(
      apiSuccess({
        accessToken,
        refreshToken: refresh.token,
        expiresAt: refresh.expiresAt.toISOString(),
        user: {
          id: user.id,
          nickname: user.nickname,
          email: user.email,
        },
      }),
    );
  });

  router.post('/refresh', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as RefreshBody;
    const presented =
      typeof body.refreshToken === 'string' ? body.refreshToken : '';
    if (!presented) {
      throw new ValidationError('refreshToken is required', {
        refreshToken: ['required'],
      });
    }

    let result;
    try {
      result = await frontendRefreshTokens.rotate(presented);
    } catch (err) {
      if (err instanceof RefreshTokenError) {
        throw new UnauthorizedError('Invalid refresh token');
      }
      throw err;
    }

    const user = await findFrontendUserById(db, result.userId);
    if (!user || user.status !== UserStatus.Active) {
      throw new UnauthorizedError('Account is not active');
    }

    const accessToken = await accessTokens.issue({
      actorId: user.id,
      actorType: ActorType.FrontendUser,
      tenantId: user.tenantId,
      permissions: [],
    });

    return c.json(
      apiSuccess({
        accessToken,
        refreshToken: result.issued.token,
        expiresAt: result.issued.expiresAt.toISOString(),
      }),
    );
  });

  router.post('/forgot-password', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const site = str(body.site);
    const identifier = str(body.identifier);
    if (!site || !identifier) {
      throw new ValidationError('site and identifier are required', {
        site: site ? [] : ['required'],
        identifier: identifier ? [] : ['required'],
      });
    }
    const tenantId = await resolveSiteId(services, site);

    // Anti-enumeration: always respond 200 regardless of whether the user
    // exists. Only issue + deliver a reset token when a match is found.
    const user = await findFrontendUserByIdentifier(db, tenantId, identifier);
    if (user) {
      const issued = await verifications.issueToken({
        tenantId,
        userId: user.id,
        type: VerificationType.PasswordReset,
      });
      const link = `Your password reset token: ${issued.token}`;
      const notify = await services.resolveNotifier(tenantId);
      const logger = c.get('logger');
      if (user.email) {
        await deliverBestEffort(
          () =>
            notify.sendEmail({
              to: user.email!,
              subject: 'Reset your password',
              body: link,
            }),
          (err) =>
            logger?.error(
              { err, userId: user.id },
              'failed to send password reset email',
            ),
        );
      } else if (user.phone) {
        await deliverBestEffort(
          () => notify.sendSms({ to: user.phone!, body: link }),
          (err) =>
            logger?.error(
              { err, userId: user.id },
              'failed to send password reset sms',
            ),
        );
      }
    }

    return c.json(
      apiSuccess({
        message: 'If the account exists, a reset token has been sent',
      }),
    );
  });

  router.post('/reset-password', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    const site = str(body.site);
    const token = str(body.token);
    const newPassword =
      typeof body.newPassword === 'string' ? body.newPassword : '';
    if (!site || !token || !newPassword) {
      throw new ValidationError('site, token and newPassword are required', {
        site: site ? [] : ['required'],
        token: token ? [] : ['required'],
        newPassword: newPassword ? [] : ['required'],
      });
    }
    if (!isStrongPassword(newPassword)) {
      throw new ValidationError('newPassword is too weak', {
        newPassword: ['too_weak'],
      });
    }
    const tenantId = await resolveSiteId(services, site);

    const consumed = await verifications.consumeToken(
      tenantId,
      VerificationType.PasswordReset,
      token,
    );
    if (!consumed) {
      throw new UnauthorizedError('Invalid or expired reset token');
    }

    const passwordHash = await hashPassword(newPassword);
    await db
      .update(frontendUsers)
      .set({ passwordHash })
      .where(eq(frontendUsers.id, consumed.userId));

    // Force re-login everywhere: a reset implies the old credentials are gone.
    await frontendRefreshTokens.revokeAllForUser(consumed.userId);
    await sessionRevocation.revokeUser(consumed.userId);

    return c.json(apiSuccess({ reset: true }));
  });

  return router;
}
