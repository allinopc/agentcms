/**
 * Permission enforcement middleware.
 *
 * Guards a route by requiring one or more permission action keys to be present
 * in the authenticated actor's permission set. Permissions were resolved
 * dynamically from `role_permissions` when the token was issued, so this check
 * reflects the actor's configured roles without hardcoding any role→action
 * relationship.
 *
 * Must run after an auth middleware has populated the `auth` context.
 */

import { createMiddleware } from 'hono/factory';
import { ForbiddenError, UnauthorizedError } from '../errors/app-error.js';
import type { AppBindings } from '../http/context.js';

/**
 * Requires the actor to hold every listed permission.
 *
 * Pass a single action for the common case; pass several to require all of them.
 */
export function requirePermission(...required: string[]) {
  return createMiddleware<AppBindings>(async (c, next) => {
    const auth = c.get('auth');
    if (!auth) {
      throw new UnauthorizedError('Authentication required');
    }
    const granted = new Set(auth.permissions);
    const missing = required.filter((action) => !granted.has(action));
    if (missing.length > 0) {
      throw new ForbiddenError(
        `Missing required permission: ${missing.join(', ')}`,
      );
    }
    await next();
  });
}
