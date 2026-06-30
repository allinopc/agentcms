/**
 * Migration runner.
 *
 * Applies pending Drizzle migrations from the repo-root `drizzle/` folder to
 * the configured database, then exits. Invoked via `pnpm db:migrate`.
 */

import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadConfig, loadDotEnv } from '../config/index.js';

const here = dirname(fileURLToPath(import.meta.url));
// src/db -> package root -> repo root /drizzle
const migrationsFolder = resolve(here, '../../../../drizzle');

async function run(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();
  const pool = new Pool({ connectionString: config.databaseUrl, max: 1 });
  const db = drizzle(pool);
  try {
    await migrate(db, { migrationsFolder });
    console.log('migrations applied successfully');
  } finally {
    await pool.end();
  }
}

run().catch((err) => {
  console.error('migration failed:', err);
  process.exit(1);
});
