/**
 * Admin media routes (Phase 5).
 *
 * Mounted at `/api/admin/media`. Upload accepts a multipart form (`file`
 * field); list/delete are id-based. All routes run requireAdminAuth +
 * resolveTenant and are gated by manage_media; media is always scoped to the
 * active site.
 *
 * - GET    /     — list media for the active site
 * - POST   /     — upload a file (multipart/form-data, field "file")
 * - DELETE /:id  — delete a media asset (object + row)
 */

import { Hono } from 'hono';
import { apiSuccess, AdminPermission, ActorType } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import {
  UnauthorizedError,
  ValidationError,
} from '../../errors/app-error.js';
import { requireAdminAuth } from '../../middleware/require-admin-auth.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { resolveTenant } from '../../middleware/resolve-tenant.js';
import type { MediaWithUrl } from '../../media/media-service.js';

function activeSiteId(tenantId: string | null): string {
  if (!tenantId) throw new UnauthorizedError('No active site context');
  return tenantId;
}

function serialize(m: MediaWithUrl) {
  return {
    id: m.id,
    filename: m.filename,
    url: m.url,
    mimeType: m.mimeType,
    sizeBytes: m.sizeBytes,
    uploadedByType: m.uploadedByType,
    createdAt: m.createdAt,
  };
}

/** Reads the `file` field from a multipart form into a validated upload. */
export async function readUploadFile(c: {
  req: { parseBody: () => Promise<Record<string, unknown>> };
}): Promise<{ filename: string; mimeType: string; body: Buffer }> {
  const form = await c.req.parseBody();
  const file = form.file;
  if (!(file instanceof File)) {
    throw new ValidationError('Invalid media upload', { file: ['required'] });
  }
  const body = Buffer.from(await file.arrayBuffer());
  return {
    filename: file.name,
    mimeType: file.type,
    body,
  };
}

export function createMediaRoutes(services: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db, accessTokens, media } = services;

  router.use('*', requireAdminAuth(accessTokens));
  router.use('*', resolveTenant(db));

  router.get(
    '/',
    requirePermission(AdminPermission.ManageMedia),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const items = await media.list(tenantId);
      return c.json(apiSuccess({ items: items.map(serialize) }));
    },
  );

  router.post(
    '/',
    requirePermission(AdminPermission.ManageMedia),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const file = await readUploadFile(c);
      const asset = await media.upload({
        tenantId,
        filename: file.filename,
        mimeType: file.mimeType,
        body: file.body,
        uploadedBy: {
          type: ActorType.Admin,
          id: c.get('auth')?.actorId ?? null,
        },
      });
      return c.json(apiSuccess(serialize(asset)), 201);
    },
  );

  router.delete(
    '/:id',
    requirePermission(AdminPermission.ManageMedia),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      await media.remove(tenantId, c.req.param('id'));
      return c.json(apiSuccess({ id: c.req.param('id'), deleted: true }));
    },
  );

  return router;
}
