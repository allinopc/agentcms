/**
 * Required frontend (site) user authentication middleware (Phase 2).
 *
 * Unlike `optionalFrontendAuth` (which never rejects), this guards self-service
 * account endpoints: it requires a valid frontend-user access token AND
 * re-reads the user's current status from the database, so a token issued
 * before the account was disabled is rejected immediately rather than at TTL
 * expiry. On success it populates `frontendUser` with the live status.
 *
 * Rejects with 401 on: missing/invalid/expired token, wrong actor type,
 * missing tenant claim, unknown user, or non-active status.
 */

import { createMiddleware } from 'hono/factory';
import { ActorType, UserStatus } from '@agentcms/shared';
import { eq } from 'drizzle-orm';
import type { AppBindings } from '../http/context.js';
import type { AccessTokenService } from '../auth/access-token.js';
import type { Database } from '../db/client.js';
import { UnauthorizedError } from '../errors/app-error.js';
import { frontendUsers } from '../db/schema/index.js';

function extractBearer(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1]!.trim() : null;
}

/** Builds middleware that authenticates a frontend user and verifies status. */
export function requireFrontendAuth(
  accessTokens: AccessTokenService,
  db: Database,
) {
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

    if (
      claims.actorType !== ActorType.FrontendUser ||
      !claims.tenantId ||
      typeof claims.sub !== 'string'
    ) {
      throw new UnauthorizedError('Not a frontend-user token');
    }

    // Re-read live status: a disabled/deleted user is rejected immediately.
    const [user] = await db
      .select({
        id: frontendUsers.id,
        tenantId: frontendUsers.tenantId,
        status: frontendUsers.status,
      })
      .from(frontendUsers)
      .where(eq(frontendUsers.id, claims.sub))
      .limit(1);

    if (
      !user ||
      user.tenantId !== claims.tenantId ||
      user.status !== UserStatus.Active
    ) {
      throw new UnauthorizedError('Account is not active');
    }

    c.set('frontendUser', {
      userId: user.id,
      tenantId: user.tenantId,
      status: user.status,
    });

    await next();
  });
}
