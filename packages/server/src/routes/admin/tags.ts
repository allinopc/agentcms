/**
 * Admin tag routes (Task 8.5).
 *
 * Create/list/delete flat tags, scoped to the active site and gated by
 * manage_taxonomy. All routes run requireAdminAuth + resolveTenant.
 *
 * - GET    /     — list tags for the active site
 * - POST   /     — create a tag
 * - DELETE /:id  — delete a tag
 */

import { Hono } from 'hono';
import { apiSuccess, AdminPermission } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { UnauthorizedError } from '../../errors/app-error.js';
import { requireAdminAuth } from '../../middleware/require-admin-auth.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { resolveTenant } from '../../middleware/resolve-tenant.js';
import { createTag, listTags, deleteTag } from '../../tags/tag-service.js';
import type { Tag } from '../../db/schema/index.js';

function activeSiteId(tenantId: string | null): string {
  if (!tenantId) throw new UnauthorizedError('No active site context');
  return tenantId;
}

function serialize(t: Tag) {
  return { id: t.id, name: t.name, slug: t.slug, createdAt: t.createdAt };
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

export function createTagRoutes(services: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db, accessTokens } = services;

  router.use('*', requireAdminAuth(accessTokens));
  router.use('*', resolveTenant(db));

  router.get('/', async (c) => {
    const tenantId = activeSiteId(c.get('tenant')!.tenantId);
    const items = await listTags(db, tenantId);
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
      const tag = await createTag(db, {
        tenantId,
        name: str(body.name) ?? '',
        slug: str(body.slug) ?? '',
      });
      return c.json(apiSuccess(serialize(tag)), 201);
    },
  );

  router.delete(
    '/:id',
    requirePermission(AdminPermission.ManageTaxonomy),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      await deleteTag(db, tenantId, c.req.param('id'));
      return c.json(apiSuccess({ id: c.req.param('id'), deleted: true }));
    },
  );

  return router;
}
