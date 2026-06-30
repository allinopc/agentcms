/**
 * Tenant (site) resolution middleware for admin requests.
 *
 * Admin requests must operate against an explicit site. The active site is
 * selected via the `x-tenant-id` header:
 *  - Platform-level admins (token tenantId NULL = super admin) may switch to
 *    any existing site.
 *  - Site-scoped admins may only select a site they are authorized for (their
 *    home tenant or an explicit `admin_user_sites` grant).
 *
 * On success the resolved tenant id is written to the `tenant` context.
 * Failures map to 400 (missing) / 403 (unauthorized) / 404 (unknown site).
 *
 * Must run after `requireAdminAuth`.
 */

import { createMiddleware } from 'hono/factory';
import { eq } from 'drizzle-orm';
import {
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../errors/app-error.js';
import { TENANT_HEADER, type AppBindings } from '../http/context.js';
import type { Database } from '../db/client.js';
import { tenants } from '../db/schema/index.js';
import { canAccessSite, findAdminById } from '../auth/admin-identity.js';

/** Builds tenant-resolution middleware bound to the database. */
export function resolveTenant(db: Database) {
  return createMiddleware<AppBindings>(async (c, next) => {
    const auth = c.get('auth');
    if (!auth) {
      throw new UnauthorizedError('Authentication required');
    }

    const requested = c.req.header(TENANT_HEADER)?.trim();
    if (!requested) {
      throw new ValidationError('Missing site context', {
        [TENANT_HEADER]: ['required'],
      });
    }

    // The site must exist.
    const [site] = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.id, requested))
      .limit(1);
    if (!site) {
      throw new NotFoundError('Site not found');
    }

    // Load the user to determine platform vs site scope, then authorize.
    const user = await findAdminById(db, auth.actorId);
    if (!user) {
      throw new UnauthorizedError('Account no longer exists');
    }

    const allowed = await canAccessSite(db, user, requested);
    if (!allowed) {
      throw new ForbiddenError('No access to the requested site');
    }

    c.set('tenant', { tenantId: requested });
    await next();
  });
}
