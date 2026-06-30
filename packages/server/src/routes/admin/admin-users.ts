/**
 * Admin-user + role management routes (RBAC, P2.5).
 *
 * Mounted at /api/admin/admin-users and /api/admin/roles. Every route requires
 * the manage_admin_users permission (super_admin + site_admin by default).
 *
 * Admin users:
 *  - GET    /admin-users
 *  - POST   /admin-users
 *  - GET    /admin-users/:id
 *  - PATCH  /admin-users/:id          (displayName / status / tenantId)
 *  - PUT    /admin-users/:id/roles    (replace role set)
 *  - PUT    /admin-users/:id/sites    (replace site-access set)
 *
 * Roles:
 *  - GET    /roles
 *  - POST   /roles
 *  - PATCH  /roles/:id                (rename)
 *  - PUT    /roles/:id/permissions    (replace permission set)
 *  - DELETE /roles/:id                (blocked for preset / in-use roles)
 */

import { Hono } from 'hono';
import { apiSuccess, AdminPermission } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { NotFoundError } from '../../errors/app-error.js';
import { requireAdminAuth } from '../../middleware/require-admin-auth.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { requirePlatformAdmin } from '../../middleware/require-platform-admin.js';
import { createAdminUserService } from '../../auth/admin-user-service.js';

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

export function createAdminUserRoutes(services: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db, accessTokens, sessionRevocation } = services;
  const service = createAdminUserService(db, sessionRevocation);

  router.use('*', requireAdminAuth(accessTokens));
  // Defense in depth: permission gate AND platform-admin gate. Even a
  // misconfigured custom role holding manage_admin_users cannot reach these
  // routes unless the actor is a platform-level admin (tenant_id NULL).
  router.use('*', requirePermission(AdminPermission.ManageAdminUsers));
  router.use('*', requirePlatformAdmin(db));

  // ---- Admin users ----
  router.get('/admin-users', async (c) => {
    const items = await service.listAdminUsers();
    return c.json(apiSuccess({ items }));
  });

  router.post('/admin-users', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const user = await service.createAdminUser({
      email: str(body.email) ?? '',
      password: str(body.password) ?? '',
      displayName: str(body.displayName),
      tenantId: body.tenantId === null ? null : str(body.tenantId),
      status: str(body.status),
      roleIds: strArray(body.roleIds),
      siteIds: strArray(body.siteIds),
    });
    return c.json(apiSuccess(user), 201);
  });

  router.get('/admin-users/:id', async (c) => {
    const user = await service.getAdminUser(c.req.param('id'));
    if (!user) throw new NotFoundError('Admin user not found');
    return c.json(apiSuccess(user));
  });

  router.patch('/admin-users/:id', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const user = await service.updateAdminUser(c.req.param('id'), {
      displayName: str(body.displayName),
      status: str(body.status),
      tenantId:
        body.tenantId === null ? null : str(body.tenantId),
    });
    return c.json(apiSuccess(user));
  });

  router.put('/admin-users/:id/roles', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { roleIds?: unknown };
    const user = await service.setAdminUserRoles(
      c.req.param('id'),
      strArray(body.roleIds),
    );
    return c.json(apiSuccess(user));
  });

  router.put('/admin-users/:id/sites', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { siteIds?: unknown };
    const user = await service.setAdminUserSites(
      c.req.param('id'),
      strArray(body.siteIds),
    );
    return c.json(apiSuccess(user));
  });

  // ---- Roles ----
  router.get('/roles', async (c) => {
    const items = await service.listRoles();
    return c.json(apiSuccess({ items }));
  });

  router.post('/roles', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const role = await service.createRole({
      key: str(body.key) ?? '',
      name: str(body.name) ?? '',
      tenantId: body.tenantId === null ? null : str(body.tenantId),
      permissions: strArray(body.permissions),
    });
    return c.json(apiSuccess(role), 201);
  });

  router.patch('/roles/:id', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { name?: unknown };
    const role = await service.updateRole(c.req.param('id'), {
      name: str(body.name),
    });
    return c.json(apiSuccess(role));
  });

  router.put('/roles/:id/permissions', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      permissions?: unknown;
    };
    const role = await service.setRolePermissions(
      c.req.param('id'),
      strArray(body.permissions),
    );
    return c.json(apiSuccess(role));
  });

  router.delete('/roles/:id', async (c) => {
    await service.deleteRole(c.req.param('id'));
    return c.json(apiSuccess({ deleted: true }));
  });

  return router;
}
