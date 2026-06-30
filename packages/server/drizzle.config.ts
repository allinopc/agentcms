/**
 * Drizzle Kit configuration.
 *
 * Schema lives under `src/db/schema`; generated SQL migrations are written to
 * the repo-root `drizzle/` directory (one level up from this package). The
 * database URL is read from the environment via the shared config loader so we
 * never duplicate connection-string parsing.
 */

import { defineConfig } from 'drizzle-kit';
import { loadConfig, loadDotEnv } from './src/config/index.js';

loadDotEnv();
const config = loadConfig();

export default defineConfig({
  schema: './src/db/schema/index.ts',
  out: '../../drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: config.databaseUrl,
  },
  strict: true,
  verbose: true,
});
