/**
 * Admin operation-log (audit trail) routes (P2.4).
 *
 * Mounted at `/api/admin/operation-logs`. Read-only. Every route runs
 * requireAdminAuth + resolveTenant and is gated by view_operation_logs; logs
 * are always scoped to the active site.
 *
 * - GET / — list audit entries (?action ?actorType ?result ?page ?pageSize)
 */

import { Hono } from 'hono';
import { apiSuccess, AdminPermission, ActorType } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { UnauthorizedError } from '../../errors/app-error.js';
import { requireAdminAuth } from '../../middleware/require-admin-auth.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { resolveTenant } from '../../middleware/resolve-tenant.js';
import {
  createOperationLogService,
  type OperationResult,
} from '../../operation-logs/operation-log-service.js';
import type { OperationLog } from '../../db/schema/index.js';

function activeSiteId(tenantId: string | null): string {
  if (!tenantId) throw new UnauthorizedError('No active site context');
  return tenantId;
}

const ACTOR_TYPES = new Set<string>(Object.values(ActorType));
const RESULTS = new Set<string>(['success', 'failure']);

function serialize(log: OperationLog) {
  return {
    id: log.id,
    actorType: log.actorType,
    actorId: log.actorId,
    action: log.action,
    resourceType: log.resourceType,
    resourceId: log.resourceId,
    result: log.result,
    metadata: log.metadata,
    createdAt: log.createdAt.toISOString(),
  };
}

export function createOperationLogRoutes(
  services: Services,
): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const logs = createOperationLogService(services.db);

  router.use('*', requireAdminAuth(services.accessTokens));
  router.use('*', resolveTenant(services.db));

  router.get(
    '/',
    requirePermission(AdminPermission.ViewOperationLogs),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const actorTypeRaw = c.req.query('actorType');
      const resultRaw = c.req.query('result');
      const pageRaw = Number(c.req.query('page'));
      const pageSizeRaw = Number(c.req.query('pageSize'));

      const result = await logs.list(tenantId, {
        action: c.req.query('action') || undefined,
        actorType:
          actorTypeRaw && ACTOR_TYPES.has(actorTypeRaw)
            ? (actorTypeRaw as ActorType)
            : undefined,
        result:
          resultRaw && RESULTS.has(resultRaw)
            ? (resultRaw as OperationResult)
            : undefined,
        page: Number.isFinite(pageRaw) ? pageRaw : undefined,
        pageSize: Number.isFinite(pageSizeRaw) ? pageSizeRaw : undefined,
      });

      return c.json(
        apiSuccess({
          items: result.items.map(serialize),
          total: result.total,
          page: result.page,
          pageSize: result.pageSize,
        }),
      );
    },
  );

  return router;
}
