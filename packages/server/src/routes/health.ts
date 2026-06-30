/**
 * Health and readiness routes.
 *
 * - `GET /healthz` is a liveness probe: it always reports the process is up.
 * - `GET /readyz` is a readiness probe: it checks external dependencies
 *   (PostgreSQL, Redis) via injectable check functions and returns 503 when any
 *   dependency is unavailable, so orchestrators can withhold traffic.
 *
 * Dependency checks are injected (not imported) so the route stays unit-testable
 * without real database or Redis connections.
 */

import { Hono } from 'hono';
import { apiSuccess, apiError, ApiErrorCode } from '@agentcms/shared';
import type { AppBindings } from '../http/context.js';

/** Result of a single dependency probe. */
export interface DependencyStatus {
  ok: boolean;
  /** Optional human-readable detail (e.g. error reason). Never a secret. */
  detail?: string;
}

/** Injectable readiness checks for external dependencies. */
export interface ReadinessChecks {
  database: () => Promise<DependencyStatus>;
  redis: () => Promise<DependencyStatus>;
}

/** Static service version surfaced by the liveness probe. */
const SERVICE_VERSION = '0.0.0';

/** Builds the health router. `now` is injectable for deterministic tests. */
export function createHealthRoutes(
  checks: ReadinessChecks,
  now: () => string = () => new Date().toISOString(),
): Hono<AppBindings> {
  const router = new Hono<AppBindings>();

  router.get('/healthz', (c) => {
    return c.json(
      apiSuccess({
        status: 'ok',
        version: SERVICE_VERSION,
        timestamp: now(),
      }),
    );
  });

  router.get('/readyz', async (c) => {
    const [database, redis] = await Promise.all([
      runCheck(checks.database),
      runCheck(checks.redis),
    ]);

    const ready = database.ok && redis.ok;
    const body = {
      status: ready ? 'ready' : 'not_ready',
      timestamp: now(),
      dependencies: { database, redis },
    };

    if (ready) {
      return c.json(apiSuccess(body));
    }

    // Surface as a structured error envelope with a 503 so probes treat the
    // instance as not-ready while keeping the dependency breakdown visible.
    return c.json(
      apiError(ApiErrorCode.Internal, 'service not ready', {
        requestId: c.get('requestId'),
        details: {
          database: database.ok ? [] : [database.detail ?? 'unavailable'],
          redis: redis.ok ? [] : [redis.detail ?? 'unavailable'],
        },
      }),
      503,
    );
  });

  return router;
}

/** Runs a dependency check, converting thrown errors into a failed status. */
async function runCheck(
  check: () => Promise<DependencyStatus>,
): Promise<DependencyStatus> {
  try {
    return await check();
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? err.message : 'check failed',
    };
  }
}
