/**
 * Agent media routes (Phase 5).
 *
 * Mounted under `/api/agent/media`. A single upload endpoint, gated by the
 * key's `upload_media` scope and scoped to the key's tenant. Agents may upload
 * media but cannot list or delete it — there is deliberately no GET/DELETE
 * route here (the admin API owns media management).
 *
 * - POST / — upload a file (multipart/form-data, field "file")
 */

import { Hono } from 'hono';
import { apiSuccess, AgentAllowedAction, ActorType } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { UnauthorizedError } from '../../errors/app-error.js';
import { requireAgentKey } from '../../middleware/require-agent-key.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { createApiKeyService } from '../../agent-auth/api-key-service.js';
import { readUploadFile } from '../admin/media.js';

function tenantOf(c: {
  get: (k: 'tenant') => { tenantId: string | null } | undefined;
}): string {
  const tenantId = c.get('tenant')?.tenantId;
  if (!tenantId) throw new UnauthorizedError('No tenant context');
  return tenantId;
}

export function createAgentMediaRoutes(services: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const keyService = createApiKeyService({
    db: services.db,
    salt: services.config.apiKeySalt,
  });

  router.use('*', requireAgentKey(keyService));

  router.post(
    '/',
    requirePermission(AgentAllowedAction.UploadMedia),
    async (c) => {
      const tenantId = tenantOf(c);
      const file = await readUploadFile(c);
      const asset = await services.media.upload({
        tenantId,
        filename: file.filename,
        mimeType: file.mimeType,
        body: file.body,
        uploadedBy: { type: ActorType.Agent, id: c.get('auth')!.actorId },
      });
      return c.json(
        apiSuccess({
          id: asset.id,
          filename: asset.filename,
          url: asset.url,
          mimeType: asset.mimeType,
          sizeBytes: asset.sizeBytes,
          createdAt: asset.createdAt,
        }),
        201,
      );
    },
  );

  return router;
}
