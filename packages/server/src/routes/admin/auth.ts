/**
 * Admin authentication routes.
 *
 * - POST /login   — email + password → access token + refresh token
 * - POST /refresh — rotate a refresh token → new access + refresh tokens
 * - POST /logout  — force-revoke all refresh tokens for the current user
 * - GET  /me      — current admin profile + accessible sites (no password hash)
 *
 * Login intentionally returns the same error for unknown email and wrong
 * password to avoid leaking which emails exist.
 */

import { Hono } from 'hono';
import { apiSuccess } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { UnauthorizedError, ValidationError } from '../../errors/app-error.js';
import { verifyPassword } from '../../auth/password.js';
import {
  findAdminByEmail,
  findAdminById,
  resolveAdminPermissions,
} from '../../auth/admin-identity.js';
import {
  listAccessibleSites,
  serializeSite,
} from '../../sites/site-service.js';
import { RefreshTokenError } from '../../auth/refresh-token.js';
import { requireAdminAuth } from '../../middleware/require-admin-auth.js';

interface LoginBody {
  email?: unknown;
  password?: unknown;
}

interface RefreshBody {
  refreshToken?: unknown;
}

export function createAdminAuthRoutes(services: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db, accessTokens, refreshTokens } = services;

  router.post('/login', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as LoginBody;
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !password) {
      throw new ValidationError('Email and password are required', {
        email: email ? [] : ['required'],
        password: password ? [] : ['required'],
      });
    }

    const invalid = new UnauthorizedError('Invalid email or password');

    const user = await findAdminByEmail(db, email);
    if (!user) {
      // Run a dummy verify to reduce timing signal, then fail uniformly.
      await verifyPassword(password, 'scrypt$16384$00$00');
      throw invalid;
    }
    const ok = await verifyPassword(password, user.passwordHash);
    if (!ok) throw invalid;
    if (user.status !== 'active') {
      throw new UnauthorizedError('Account is not active');
    }

    const permissions = await resolveAdminPermissions(db, user.id);
    const accessToken = await accessTokens.issue({
      actorId: user.id,
      actorType: 'admin',
      tenantId: user.tenantId,
      permissions,
    });
    const refresh = await refreshTokens.issueForUser(user.id);

    return c.json(
      apiSuccess({
        accessToken,
        refreshToken: refresh.token,
        expiresAt: refresh.expiresAt.toISOString(),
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
      result = await refreshTokens.rotate(presented);
    } catch (err) {
      if (err instanceof RefreshTokenError) {
        throw new UnauthorizedError('Invalid refresh token');
      }
      throw err;
    }

    const user = await findAdminById(db, result.userId);
    if (!user || user.status !== 'active') {
      throw new UnauthorizedError('Account is not active');
    }

    const permissions = await resolveAdminPermissions(db, user.id);
    const accessToken = await accessTokens.issue({
      actorId: user.id,
      actorType: 'admin',
      tenantId: user.tenantId,
      permissions,
    });

    return c.json(
      apiSuccess({
        accessToken,
        refreshToken: result.issued.token,
        expiresAt: result.issued.expiresAt.toISOString(),
      }),
    );
  });

  router.post('/logout', requireAdminAuth(accessTokens), async (c) => {
    const auth = c.get('auth')!;
    await refreshTokens.revokeAllForUser(auth.actorId);
    // Instantly invalidate already-issued access tokens, not just refresh.
    await services.sessionRevocation.revokeUser(auth.actorId);
    return c.json(apiSuccess({ loggedOut: true }));
  });

  router.get('/me', requireAdminAuth(accessTokens), async (c) => {
    const auth = c.get('auth')!;
    const user = await findAdminById(db, auth.actorId);
    if (!user) {
      throw new UnauthorizedError('Account no longer exists');
    }
    const sites = await listAccessibleSites(db, {
      id: user.id,
      tenantId: user.tenantId,
    });
    return c.json(
      apiSuccess({
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        tenantId: user.tenantId,
        status: user.status,
        permissions: auth.permissions,
        accessibleSites: sites.map(serializeSite),
        // platform-level admins access all sites
        isPlatformAdmin: user.tenantId === null,
      }),
    );
  });

  return router;
}
