/**
 * Admin API route group.
 *
 * Mounted at `/api/admin`. Hosts authentication (`/auth/*`) and API key
 * management (`/api-keys/*`). A ping endpoint remains for liveness checks.
 */

import { Hono } from 'hono';
import { apiSuccess } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { createAdminAuthRoutes } from './auth.js';
import { createApiKeyRoutes } from './api-keys.js';
import { createSiteRoutes } from './sites.js';
import { createContentModelRoutes } from './content-models.js';
import { createContentEntryRoutes } from './content-entries.js';
import { createCategoryRoutes } from './categories.js';
import { createTagRoutes } from './tags.js';
import { createUserRoutes } from './users.js';
import { createMembershipPlanRoutes } from './membership-plans.js';
import { createOrderRoutes } from './orders.js';
import { createMediaRoutes } from './media.js';
import { createOnboardingRoutes } from './onboarding.js';
import { createOperationLogRoutes } from './operation-logs.js';
import { createAdminUserRoutes } from './admin-users.js';

export function createAdminRoutes(services?: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();

  router.get('/ping', (c) => {
    return c.json(apiSuccess({ api: 'admin', status: 'ok' }));
  });

  if (services) {
    router.route('/auth', createAdminAuthRoutes(services));
    router.route('/api-keys', createApiKeyRoutes(services));
    router.route('/sites', createSiteRoutes(services));
    router.route('/content-models', createContentModelRoutes(services));
    router.route('/content-entries', createContentEntryRoutes(services));
    router.route('/categories', createCategoryRoutes(services));
    router.route('/tags', createTagRoutes(services));
    router.route('/users', createUserRoutes(services));
    router.route('/membership-plans', createMembershipPlanRoutes(services));
    router.route('/orders', createOrderRoutes(services));
    router.route('/media', createMediaRoutes(services));
    router.route('/onboarding', createOnboardingRoutes(services));
    router.route('/operation-logs', createOperationLogRoutes(services));
    // Admin-user + role management. The router owns both /admin-users/* and
    // /roles/* paths, so it mounts at the admin root.
    router.route('/', createAdminUserRoutes(services));
  }

  return router;
}
