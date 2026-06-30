/**
 * Smoke E2E (part 2): every admin page loads without crashing.
 *
 * Shallow by design — for each route, navigate there and assert the app shell
 * rendered and the top-level ErrorBoundary did NOT trip. This catches white
 * screens, render crashes, and broken imports across all pages cheaply; deeper
 * interaction is covered by the per-feature specs. Relies on the seeded super
 * admin + auto-selected site.
 */

import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

const ROUTES = [
  '/',
  '/content',
  '/content/new',
  '/content-models',
  '/content-models/new',
  '/taxonomy',
  '/users',
  '/membership-plans',
  '/orders',
  '/payments',
  '/media',
  '/onboarding',
  '/sites',
  '/api-keys',
  '/operation-logs',
  '/admin-users',
  '/roles',
];

test.beforeEach(async ({ page }) => {
  await login(page);
});

for (const route of ROUTES) {
  test(`page loads without crashing: ${route}`, async ({ page }) => {
    await page.goto(route);
    // App shell is present (we're inside the authed layout, not bounced to login).
    await expect(page.getByTestId('app-content')).toBeVisible();
    // The top-level ErrorBoundary fallback must not have rendered.
    await expect(page.getByTestId('error-boundary')).toHaveCount(0);
  });
}
