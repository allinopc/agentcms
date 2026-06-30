/**
 * Test database utilities.
 *
 * Helpers for integration tests: a client bound to the isolated test database
 * (URL must contain "test", enforced by config) and a truncate helper to reset
 * state between tests. These never run against dev/prod because they require
 * NODE_ENV=test config resolution.
 */

import { sql } from 'drizzle-orm';
import { loadConfig, loadDotEnv } from '../../config/index.js';
import { createDbClient, type DbClient } from '../client.js';

/**
 * All phase-1 table names in dependency order is unnecessary for TRUNCATE ...
 * CASCADE, but we list them explicitly so a typo surfaces immediately rather
 * than silently skipping a table.
 */
const ALL_TABLES = [
  'media',
  'content_entry_categories',
  'content_entry_tags',
  'content_versions',
  'content_entries',
  'content_models',
  'categories',
  'tags',
  'api_keys',
  'operation_logs',
  'payment_callbacks',
  'payments',
  'orders',
  'memberships',
  'membership_plans',
  'frontend_user_verifications',
  'frontend_user_refresh_tokens',
  'frontend_users',
  'admin_refresh_tokens',
  'admin_user_roles',
  'admin_user_sites',
  'role_permissions',
  'roles',
  'admin_users',
  'tenants',
] as const;

/** Creates a DbClient for the test database (config enforces the "test" URL). */
export function createTestDbClient(): DbClient {
  loadDotEnv();
  const config = loadConfig({ ...process.env, NODE_ENV: 'test' });
  return createDbClient(config.databaseUrl, { max: 2 });
}

/** Truncates every phase-1 table and restarts identities. */
export async function truncateAll(client: DbClient): Promise<void> {
  const list = ALL_TABLES.map((t) => `"${t}"`).join(', ');
  await client.db.execute(
    sql.raw(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`),
  );
}
