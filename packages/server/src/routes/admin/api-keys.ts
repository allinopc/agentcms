/**
 * Admin API key management routes.
 *
 * Mounted under the admin API. All routes require an authenticated admin with
 * the `manage_api_keys` permission and a resolved active site; keys are scoped
 * to that site.
 *
 * - POST   /        — create a key (plaintext returned ONCE)
 * - GET    /        — list keys for the active site (never returns plaintext)
 * - POST   /:id/disable — disable a key
 *
 * Scope is validated against the Agent allow-list: forbidden actions
 * (publish/delete/modify_*) are rejected with a clear validation error.
 */

import { Hono } from 'hono';
import { eq, and, desc } from 'drizzle-orm';
import { apiSuccess, AdminPermission, ActorType } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { ValidationError, NotFoundError } from '../../errors/app-error.js';
import { requireAdminAuth } from '../../middleware/require-admin-auth.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { resolveTenant } from '../../middleware/resolve-tenant.js';
import {
  createApiKeyService,
  InvalidScopeError,
} from '../../agent-auth/api-key-service.js';
import { createOperationLogService } from '../../operation-logs/operation-log-service.js';
import { apiKeys } from '../../db/schema/index.js';

interface CreateKeyBody {
  name?: unknown;
  scope?: unknown;
  expiresAt?: unknown;
}

export function createApiKeyRoutes(services: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db, accessTokens, config } = services;
  const keyService = createApiKeyService({ db, salt: config.apiKeySalt });
  const logs = createOperationLogService(db);

  // Every route: authenticated admin + active site + manage_api_keys.
  router.use('*', requireAdminAuth(accessTokens));
  router.use('*', resolveTenant(db));
  router.use('*', requirePermission(AdminPermission.ManageApiKeys));

  router.post('/', async (c) => {
    const tenantId = c.get('tenant')!.tenantId!;
    const auth = c.get('auth')!;
    const body = (await c.req.json().catch(() => ({}))) as CreateKeyBody;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const scope = Array.isArray(body.scope)
      ? body.scope.filter((s): s is string => typeof s === 'string')
      : [];
    if (!name) {
      throw new ValidationError('name is required', { name: ['required'] });
    }
    if (scope.length === 0) {
      throw new ValidationError('scope must be a non-empty array', {
        scope: ['required'],
      });
    }
    let expiresAt: Date | null = null;
    if (typeof body.expiresAt === 'string' && body.expiresAt) {
      const parsed = new Date(body.expiresAt);
      if (Number.isNaN(parsed.getTime())) {
        throw new ValidationError('expiresAt must be a valid date', {
          expiresAt: ['invalid'],
        });
      }
      // A past expiry would mint a key that is dead on arrival — reject it so
      // the caller learns immediately instead of getting a key that 401s.
      if (parsed.getTime() <= Date.now()) {
        throw new ValidationError('expiresAt must be in the future', {
          expiresAt: ['must_be_future'],
        });
      }
      expiresAt = parsed;
    }

    let created;
    try {
      created = await keyService.create({ tenantId, name, scope, expiresAt });
    } catch (err) {
      if (err instanceof InvalidScopeError) {
        throw new ValidationError(
          'Scope contains actions an Agent is not allowed to perform',
          { scope: err.invalid },
        );
      }
      throw err;
    }

    await logs.record({
      tenantId,
      actorType: ActorType.Admin,
      actorId: auth.actorId,
      action: 'api_key.create',
      resourceType: 'api_key',
      resourceId: created.record.id,
      result: 'success',
      metadata: { name: created.record.name, scope: created.record.scope },
    });

    return c.json(
      apiSuccess({
        // Plaintext shown exactly once.
        key: created.plaintext,
        id: created.record.id,
        name: created.record.name,
        scope: created.record.scope,
        expiresAt: created.record.expiresAt?.toISOString() ?? null,
      }),
      201,
    );
  });

  router.get('/', async (c) => {
    const tenantId = c.get('tenant')!.tenantId!;
    const rows = await db
      .select({
        id: apiKeys.id,
        name: apiKeys.name,
        scope: apiKeys.scope,
        enabled: apiKeys.enabled,
        lastUsedAt: apiKeys.lastUsedAt,
        expiresAt: apiKeys.expiresAt,
        createdAt: apiKeys.createdAt,
      })
      .from(apiKeys)
      .where(eq(apiKeys.tenantId, tenantId))
      .orderBy(desc(apiKeys.createdAt));
    // Note: keyHash is intentionally never selected.
    return c.json(apiSuccess({ items: rows }));
  });

  router.post('/:id/disable', async (c) => {
    const tenantId = c.get('tenant')!.tenantId!;
    const auth = c.get('auth')!;
    const id = c.req.param('id');
    const [updated] = await db
      .update(apiKeys)
      .set({ enabled: false })
      .where(and(eq(apiKeys.id, id), eq(apiKeys.tenantId, tenantId)))
      .returning({ id: apiKeys.id });
    if (!updated) {
      throw new NotFoundError('API key not found');
    }
    await logs.record({
      tenantId,
      actorType: ActorType.Admin,
      actorId: auth.actorId,
      action: 'api_key.disable',
      resourceType: 'api_key',
      resourceId: updated.id,
      result: 'success',
    });
    return c.json(apiSuccess({ id: updated.id, enabled: false }));
  });

  return router;
}
