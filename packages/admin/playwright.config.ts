/**
 * Playwright E2E config.
 *
 * Drives the admin SPA against a running backend. The backend stack (Postgres +
 * Redis + server, migrated and seeded) is expected on :3000 — bring it up with
 * the docker test stack (see e2e/README.md). Playwright starts the admin Vite
 * dev server itself; Vite proxies /api to the backend.
 *
 * E2E_BASE_URL overrides the target when testing a prebuilt/preview server.
 */

import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:5173';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  // Only auto-start the admin server when targeting the default local URL.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'pnpm dev',
        url: 'http://localhost:5173',
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
