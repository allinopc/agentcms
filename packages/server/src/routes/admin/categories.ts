/**
 * Admin category routes (Task 8.5).
 *
 * CRUD for hierarchical categories, scoped to the active site and gated by
 * manage_taxonomy. All routes run requireAdminAuth + resolveTenant.
 *
 * - GET    /        — list categories for the active site
 * - POST   /        — create a category
 * - PATCH  /:id     — update a category
 * - DELETE /:id     — delete a category
 */

import { Hono } from 'hono';
import { apiSuccess, AdminPermission } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { UnauthorizedError } from '../../errors/app-error.js';
import { requireAdminAuth } from '../../middleware/require-admin-auth.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { resolveTenant } from '../../middleware/resolve-tenant.js';
import {
  createCategory,
  listCategories,
  updateCategory,
  deleteCategory,
} from '../../categories/category-service.js';
import type { Category } from '../../db/schema/index.js';

function activeSiteId(tenantId: string | null): string {
  if (!tenantId) throw new UnauthorizedError('No active site context');
  return tenantId;
}

function serialize(c: Category) {
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    parentId: c.parentId,
    sort: c.sort,
    enabled: c.enabled,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

export function createCategoryRoutes(services: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db, accessTokens } = services;

  router.use('*', requireAdminAuth(accessTokens));
  router.use('*', resolveTenant(db));

  router.get('/', async (c) => {
    const tenantId = activeSiteId(c.get('tenant')!.tenantId);
    const items = await listCategories(db, tenantId);
    return c.json(apiSuccess({ items: items.map(serialize) }));
  });

  router.post(
    '/',
    requirePermission(AdminPermission.ManageTaxonomy),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const body = (await c.req.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const category = await createCategory(db, {
        tenantId,
        name: str(body.name) ?? '',
        slug: str(body.slug) ?? '',
        parentId: str(body.parentId) ?? null,
        sort: typeof body.sort === 'number' ? body.sort : undefined,
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      });
      return c.json(apiSuccess(serialize(category)), 201);
    },
  );

  router.patch(
    '/:id',
    requirePermission(AdminPermission.ManageTaxonomy),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const body = (await c.req.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const category = await updateCategory(db, tenantId, c.req.param('id'), {
        name: str(body.name),
        slug: str(body.slug),
        parentId: 'parentId' in body ? (str(body.parentId) ?? null) : undefined,
        sort: typeof body.sort === 'number' ? body.sort : undefined,
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      });
      return c.json(apiSuccess(serialize(category)));
    },
  );

  router.delete(
    '/:id',
    requirePermission(AdminPermission.ManageTaxonomy),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      await deleteCategory(db, tenantId, c.req.param('id'));
      return c.json(apiSuccess({ id: c.req.param('id'), deleted: true }));
    },
  );

  return router;
}
