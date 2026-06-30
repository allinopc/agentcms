/**
 * Agent API key authentication middleware.
 *
 * Agent API requests authenticate with an API key supplied via the
 * `x-api-key` header (or `Authorization: Bearer <key>`). The middleware
 * verifies status, expiry, and binds the request to the key's tenant and
 * scope. On success it populates the `auth` context (actorType 'agent',
 * permissions = key scope) and the `tenant` context.
 *
 * All failure modes — missing, malformed, unknown, disabled, expired — return
 * 401 with a generic message so the key state is not enumerable.
 */

import { createMiddleware } from 'hono/factory';
import type { AuthContext, TenantContext } from '@agentcms/shared';
import { UnauthorizedError } from '../errors/app-error.js';
import type { AppBindings } from '../http/context.js';
import type { ApiKeyService } from '../agent-auth/api-key-service.js';

export const API_KEY_HEADER = 'x-api-key';

function extractKey(c: {
  req: { header: (name: string) => string | undefined };
}): string | null {
  const direct = c.req.header(API_KEY_HEADER)?.trim();
  if (direct) return direct;
  const auth = c.req.header('authorization')?.trim();
  if (auth) {
    const match = /^Bearer\s+(.+)$/i.exec(auth);
    if (match) return match[1]!.trim();
  }
  return null;
}

/** Builds middleware that authenticates Agent requests via API key. */
export function requireAgentKey(apiKeys: ApiKeyService) {
  return createMiddleware<AppBindings>(async (c, next) => {
    const presented = extractKey(c);
    if (!presented) {
      throw new UnauthorizedError('Missing API key');
    }

    const result = await apiKeys.verify(presented);
    if (!result.ok || !result.key) {
      throw new UnauthorizedError('Invalid API key');
    }

    const key = result.key;
    const auth: AuthContext = {
      actorType: 'agent',
      actorId: key.id,
      permissions: key.scope,
    };
    const tenant: TenantContext = { tenantId: key.tenantId };

    c.set('auth', auth);
    c.set('tenant', tenant);

    await next();
  });
}
