/**
 * Public API route group.
 *
 * Mounted at `/api/public`. Phase-1 scope: a ping endpoint, frontend-user auth
 * (login/refresh), and published content read endpoints. The site is selected
 * by its slug via the `?site=` query parameter (phase-1 tenant resolution); no
 * admin auth here, but the optional frontend-auth middleware resolves a
 * logged-in site user when a token is present (unlocking login-gated content).
 */

import { Hono } from 'hono';
import { apiSuccess } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { optionalFrontendAuth } from '../../middleware/optional-frontend-auth.js';
import { createPublicAuthRoutes } from './auth.js';
import { createPublicAccountRoutes } from './account.js';
import { createPublicContentRoutes } from './content.js';
import { createPublicOrderRoutes } from './orders.js';

export function createPublicRoutes(services?: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();

  router.get('/ping', (c) => {
    return c.json(apiSuccess({ api: 'public', status: 'ok' }));
  });

  if (services) {
    // Resolve a frontend user from a Bearer token when present (never rejects).
    router.use('*', optionalFrontendAuth(services.accessTokens));

    router.route('/auth', createPublicAuthRoutes(services));
    router.route('/account', createPublicAccountRoutes(services));
    router.route('/content', createPublicContentRoutes(services));
    router.route('/orders', createPublicOrderRoutes(services));
  }

  return router;
}
