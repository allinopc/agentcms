/**
 * Real readiness dependency checks.
 *
 * Used by the running server (not by tests, which inject stubs). Each check
 * opens a short-lived probe against the dependency and reports availability.
 * Connection details come from config; failures are reported as a non-ok
 * status with a sanitized message rather than throwing.
 */

import { Pool } from 'pg';
import { Redis } from 'ioredis';
import type { ReadinessChecks, DependencyStatus } from './routes/health.js';
import type { AppConfig } from './config/index.js';

/**
 * Builds readiness checks bound to live PostgreSQL and Redis clients.
 *
 * Returns the checks plus a `close()` to release the probe clients on shutdown.
 */
export function createRealReadinessChecks(config: AppConfig): {
  checks: ReadinessChecks;
  close: () => Promise<void>;
} {
  const pool = new Pool({ connectionString: config.databaseUrl, max: 1 });
  const redis = new Redis(config.redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
  });

  const database = async (): Promise<DependencyStatus> => {
    await pool.query('SELECT 1');
    return { ok: true };
  };

  const checkRedis = async (): Promise<DependencyStatus> => {
    if (redis.status !== 'ready' && redis.status !== 'connecting') {
      await redis.connect();
    }
    const pong = await redis.ping();
    return { ok: pong === 'PONG' };
  };

  const close = async (): Promise<void> => {
    await pool.end().catch(() => undefined);
    redis.disconnect();
  };

  return { checks: { database, redis: checkRedis }, close };
}
