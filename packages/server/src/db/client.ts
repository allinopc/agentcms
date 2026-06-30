/**
 * Database client factory.
 *
 * Centralizes creation of the pg Pool and the Drizzle client so routes and
 * services never instantiate connections directly. The full schema is bound so
 * queries are fully typed.
 */

import { Pool, type PoolConfig } from 'pg';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import * as schema from './schema/index.js';

export type Database = NodePgDatabase<typeof schema>;

/**
 * A query executor: either the root database or an open transaction. Services
 * accept this so their writes can enlist in a caller's transaction. Derived
 * from the transaction callback's argument so it stays correct as drizzle
 * evolves.
 */
export type DbExecutor =
  | Database
  | Parameters<Parameters<Database['transaction']>[0]>[0];

export interface DbClient {
  db: Database;
  pool: Pool;
  /** Closes the underlying pool; call on shutdown or after tests. */
  close: () => Promise<void>;
}

/**
 * Creates a Drizzle client bound to the full schema.
 *
 * `connectionString` is required; additional pool options may be supplied
 * (e.g. `max` for tests).
 */
export function createDbClient(
  connectionString: string,
  poolOptions: Omit<PoolConfig, 'connectionString'> = {},
): DbClient {
  const pool = new Pool({ connectionString, ...poolOptions });
  const db = drizzle(pool, { schema });
  return {
    db,
    pool,
    close: async () => {
      await pool.end();
    },
  };
}

export { schema };
