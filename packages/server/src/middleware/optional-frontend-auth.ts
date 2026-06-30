/**
 * Optional frontend (public) authentication middleware.
 *
 * Public API endpoints are reachable anonymously, but a logged-in frontend user
 * unlocks login-gated content. This middleware decodes a Bearer access token
 * when present and stashes the user on the request context; it NEVER rejects a
 * request. Missing, malformed, expired, or wrong-actor-type tokens simply leave
 * the viewer anonymous (`frontendUser = null`).
 *
 * Tenant scope is NOT enforced here — the token carries its own tenantId and
 * the content layer compares it against the resolved site (see
 * `resolveViewer`), so a token minted for one site does not authenticate
 * against another.
 */

import { createMiddleware } from 'hono/factory';
import { ActorType } from '@agentcms/shared';
import type { AppBindings } from '../http/context.js';
import type { AccessTokenService } from '../auth/access-token.js';

function extractBearer(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1]!.trim() : null;
}

/** Builds middleware that optionally resolves a frontend user from a JWT. */
export function optionalFrontendAuth(accessTokens: AccessTokenService) {
  return createMiddleware<AppBindings>(async (c, next) => {
    c.set('frontendUser', null);

    const token = extractBearer(c.req.header('authorization'));
    if (token) {
      try {
        const claims = await accessTokens.verify(token);
        if (
          claims.actorType === ActorType.FrontendUser &&
          claims.tenantId &&
          typeof claims.sub === 'string'
        ) {
          c.set('frontendUser', {
            userId: claims.sub,
            tenantId: claims.tenantId,
            // The token carries identity only. A token remains valid until it
            // expires even if the user is later disabled (same trade-off as the
            // admin JWT); content access re-checks status when it matters.
            status: 'active',
          });
        }
      } catch {
        // Invalid/expired token → stay anonymous.
        c.set('frontendUser', null);
      }
    }

    await next();
  });
}
