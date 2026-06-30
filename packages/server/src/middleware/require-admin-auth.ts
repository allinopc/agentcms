/**
 * Admin authentication middleware.
 *
 * Extracts a Bearer access token, verifies it, and populates the request's
 * `auth` context (actor id/type + permissions) from the token claims. The
 * tenant scope carried in the token seeds the `tenant` context; the
 * tenant-resolution middleware may narrow it for site switching.
 *
 * Rejects missing/invalid/expired tokens with 401.
 */

import { createMiddleware } from 'hono/factory';
import type { AuthContext, TenantContext } from '@agentcms/shared';
import { UnauthorizedError } from '../errors/app-error.js';
import type { AppBindings } from '../http/context.js';
import type { AccessTokenService } from '../auth/access-token.js';

function extractBearer(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1]!.trim() : null;
}

/** Builds middleware that authenticates admin requests via JWT. */
export function requireAdminAuth(accessTokens: AccessTokenService) {
  return createMiddleware<AppBindings>(async (c, next) => {
    const token = extractBearer(c.req.header('authorization'));
    if (!token) {
      throw new UnauthorizedError('Missing bearer token');
    }

    let claims;
    try {
      claims = await accessTokens.verify(token);
    } catch {
      throw new UnauthorizedError('Invalid or expired token');
    }

    if (claims.actorType !== 'admin') {
      throw new UnauthorizedError('Not an admin token');
    }

    const auth: AuthContext = {
      actorType: claims.actorType,
      actorId: claims.sub,
      permissions: claims.permissions ?? [],
    };
    const tenant: TenantContext = { tenantId: claims.tenantId ?? null };

    c.set('auth', auth);
    c.set('tenant', tenant);

    await next();
  });
}
