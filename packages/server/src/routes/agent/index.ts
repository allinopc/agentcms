/**
 * Agent API route group.
 *
 * Mounted at `/api/agent`. The public `ping` is unauthenticated for liveness;
 * everything under it requires a valid API key. Authenticated routes are
 * bounded by the Agent permission allow-list in `@agentcms/shared` — Agents
 * read content and manage drafts, and may publish or delete content only when
 * the key's scope explicitly grants those actions (owner decision); they can
 * never touch users/members/orders/payments.
 */

import { Hono } from 'hono';
import { apiSuccess } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { createApiKeyService } from '../../agent-auth/api-key-service.js';
import { requireAgentKey } from '../../middleware/require-agent-key.js';
import { createAgentContentRoutes } from './content.js';
import { createAgentMediaRoutes } from './media.js';

export function createAgentRoutes(services?: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();

  router.get('/ping', (c) => {
    return c.json(apiSuccess({ api: 'agent', status: 'ok' }));
  });

  if (services) {
    const keyService = createApiKeyService({
      db: services.db,
      salt: services.config.apiKeySalt,
    });
    // Authenticated probe: confirms the key is valid and echoes scope/tenant.
    router.get('/whoami', requireAgentKey(keyService), (c) => {
      const auth = c.get('auth')!;
      const tenant = c.get('tenant')!;
      return c.json(
        apiSuccess({
          keyId: auth.actorId,
          tenantId: tenant.tenantId,
          scope: auth.permissions,
        }),
      );
    });

    router.route('/content', createAgentContentRoutes(services));
    router.route('/media', createAgentMediaRoutes(services));
  }

  return router;
}
