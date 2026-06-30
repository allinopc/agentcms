/**
 * Loads a local `.env` file into process.env for CLI/dev entrypoints.
 *
 * The running server is configured by its process environment (Docker, shell,
 * etc.), but standalone tooling (drizzle-kit, migrate, seed) benefits from
 * reading the repo `.env`. Uses Node's built-in env-file loader (Node ≥20.6)
 * and silently no-ops if the file is absent.
 */

import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

/** Loads the repo-root `.env` if present. Safe to call multiple times. */
export function loadDotEnv(): void {
  const here = dirname(fileURLToPath(import.meta.url));
  // src/config -> package root -> packages -> repo root
  const envPath = resolve(here, '../../../../.env');
  if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
  }
}
