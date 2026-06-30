/**
 * Admin agent-onboarding route (Phase 7).
 *
 * Mounted at `/api/admin/onboarding`. Generates an integration guide for an
 * Agent/MCP client tied to one API key of the active site. Gated by
 * manage_api_keys (the same permission that mints keys). The guide never
 * includes a secret: the key is loaded by id for its name + scope only (the
 * hash is never selected), and the markdown documents capabilities, not keys.
 *
 * - GET /:keyId — onboarding guide for the given key on the active site
 */

import { Hono } from 'hono';
import { eq, and } from 'drizzle-orm';
import { apiSuccess, AdminPermission } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { UnauthorizedError, NotFoundError } from '../../errors/app-error.js';
import { requireAdminAuth } from '../../middleware/require-admin-auth.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { resolveTenant } from '../../middleware/resolve-tenant.js';
import { getSiteById } from '../../sites/site-service.js';
import { listContentModels } from '../../content-models/content-model-service.js';
import { buildAgentOnboarding } from '../../onboarding/onboarding-service.js';
import { apiKeys } from '../../db/schema/index.js';

function activeSiteId(tenantId: string | null): string {
  if (!tenantId) throw new UnauthorizedError('No active site context');
  return tenantId;
}

export function createOnboardingRoutes(services: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db, accessTokens } = services;

  router.use('*', requireAdminAuth(accessTokens));
  router.use('*', resolveTenant(db));
  router.use('*', requirePermission(AdminPermission.ManageApiKeys));

  router.get('/:keyId', async (c) => {
    const tenantId = activeSiteId(c.get('tenant')!.tenantId);

    // Load the key by id for name + scope only — the hash is never selected.
    const [key] = await db
      .select({ name: apiKeys.name, scope: apiKeys.scope })
      .from(apiKeys)
      .where(
        and(
          eq(apiKeys.id, c.req.param('keyId')),
          eq(apiKeys.tenantId, tenantId),
        ),
      )
      .limit(1);
    if (!key) throw new NotFoundError('API key not found');

    const site = await getSiteById(db, tenantId);
    if (!site) throw new NotFoundError('Site not found');
    const models = await listContentModels(db, tenantId, { enabled: true });

    // Base URL from the request origin so the guide's example URLs are correct
    // without a config setting.
    const baseUrl = new URL(c.req.url).origin;

    const guide = buildAgentOnboarding({
      site: { name: site.name, slug: site.slug },
      models: models.map((m) => ({ name: m.name, slug: m.slug })),
      apiKey: { name: key.name, scope: key.scope as string[] },
      baseUrl,
    });
    return c.json(apiSuccess(guide));
  });

  return router;
}
