/**
 * Platform-admin enforcement middleware.
 *
 * Guards routes that may only be used by platform-level admins (tenant_id
 * NULL) — currently admin-user + role management (RBAC). This is deliberately
 * stricter than a permission check: even if a site-scoped admin somehow holds
 * `manage_admin_users` (misconfigured custom role), they still cannot mint
 * super-admins or rewrite role permissions to escalate to platform level.
 *
 * Platform status is read from the database (not the token), so a user demoted
 * to a tenant scope cannot keep platform access until their token expires.
 *
 * Must run after an auth middleware has populated the `auth` context.
 */

import { createMiddleware } from 'hono/factory';
import { ForbiddenError, UnauthorizedError } from '../errors/app-error.js';
import type { AppBindings } from '../http/context.js';
import type { Database } from '../db/client.js';
import { findAdminById } from '../auth/admin-identity.js';

/** Builds middleware that allows only platform-level (tenant_id NULL) admins. */
export function requirePlatformAdmin(db: Database) {
  return createMiddleware<AppBindings>(async (c, next) => {
    const auth = c.get('auth');
    if (!auth) {
      throw new UnauthorizedError('Authentication required');
    }
    const user = await findAdminById(db, auth.actorId);
    if (!user) {
      throw new UnauthorizedError('Account no longer exists');
    }
    if (user.tenantId !== null) {
      throw new ForbiddenError('Platform administrator access required');
    }
    await next();
  });
}
