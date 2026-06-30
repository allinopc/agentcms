/**
 * Admin content-model management routes.
 *
 * - GET  /        — list models for the active site (optional ?enabled= filter)
 * - GET  /:id     — model detail (scoped to the active site)
 * - POST /        — create a model (requires manage_content_models)
 *
 * Every route runs requireAdminAuth + resolveTenant, so the active site comes
 * from the validated `x-tenant-id` header and models are always tenant-scoped.
 * A model id from another tenant returns 404 (no cross-tenant disclosure).
 */

import { Hono } from 'hono';
import { apiSuccess, AdminPermission } from '@agentcms/shared';
import type { ContentFieldDefinition } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { NotFoundError, UnauthorizedError } from '../../errors/app-error.js';
import { requireAdminAuth } from '../../middleware/require-admin-auth.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { resolveTenant } from '../../middleware/resolve-tenant.js';
import {
  createContentModel,
  listContentModels,
  getContentModelById,
  updateContentModel,
  deleteContentModel,
} from '../../content-models/content-model-service.js';
import type { ContentModel } from '../../db/schema/index.js';

interface CreateBody {
  name?: unknown;
  slug?: unknown;
  fields?: unknown;
  enabled?: unknown;
}

function serializeModel(model: ContentModel) {
  return {
    id: model.id,
    tenantId: model.tenantId,
    name: model.name,
    slug: model.slug,
    fields: model.fields,
    enabled: model.enabled,
    createdAt: model.createdAt,
    updatedAt: model.updatedAt,
  };
}

/**
 * Returns the active site id from context. After resolveTenant this is always
 * a concrete id; the guard narrows the `string | null` context type and
 * defends against route misordering.
 */
function activeSiteId(tenantId: string | null): string {
  if (!tenantId) {
    throw new UnauthorizedError('No active site context');
  }
  return tenantId;
}

export function createContentModelRoutes(
  services: Services,
): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db, accessTokens } = services;

  router.use('*', requireAdminAuth(accessTokens));
  router.use('*', resolveTenant(db));

  router.get('/', async (c) => {
    const tenant = c.get('tenant')!;
    const enabledParam = c.req.query('enabled');
    const filter =
      enabledParam === undefined ? {} : { enabled: enabledParam === 'true' };
    const models = await listContentModels(
      db,
      activeSiteId(tenant.tenantId),
      filter,
    );
    return c.json(apiSuccess({ items: models.map(serializeModel) }));
  });

  router.get('/:id', async (c) => {
    const tenant = c.get('tenant')!;
    const model = await getContentModelById(
      db,
      activeSiteId(tenant.tenantId),
      c.req.param('id'),
    );
    if (!model) throw new NotFoundError('Content model not found');
    return c.json(apiSuccess(serializeModel(model)));
  });

  router.post(
    '/',
    requirePermission(AdminPermission.ManageContentModels),
    async (c) => {
      const tenant = c.get('tenant')!;
      const body = (await c.req.json().catch(() => ({}))) as CreateBody;
      const model = await createContentModel(db, {
        tenantId: activeSiteId(tenant.tenantId),
        name: typeof body.name === 'string' ? body.name : '',
        slug: typeof body.slug === 'string' ? body.slug : '',
        fields: Array.isArray(body.fields)
          ? (body.fields as ContentFieldDefinition[])
          : [],
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      });
      return c.json(apiSuccess(serializeModel(model)), 201);
    },
  );

  router.patch(
    '/:id',
    requirePermission(AdminPermission.ManageContentModels),
    async (c) => {
      const tenant = c.get('tenant')!;
      const body = (await c.req.json().catch(() => ({}))) as CreateBody;
      const model = await updateContentModel(
        db,
        activeSiteId(tenant.tenantId),
        c.req.param('id'),
        {
          name: typeof body.name === 'string' ? body.name : undefined,
          slug: typeof body.slug === 'string' ? body.slug : undefined,
          fields: Array.isArray(body.fields)
            ? (body.fields as ContentFieldDefinition[])
            : undefined,
          enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        },
      );
      if (!model) throw new NotFoundError('Content model not found');
      return c.json(apiSuccess(serializeModel(model)));
    },
  );

  router.delete(
    '/:id',
    requirePermission(AdminPermission.ManageContentModels),
    async (c) => {
      const tenant = c.get('tenant')!;
      const ok = await deleteContentModel(
        db,
        activeSiteId(tenant.tenantId),
        c.req.param('id'),
      );
      if (!ok) throw new NotFoundError('Content model not found');
      return c.json(apiSuccess({ id: c.req.param('id') }));
    },
  );

  return router;
}
