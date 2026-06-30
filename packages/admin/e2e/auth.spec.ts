/**
 * Smoke E2E: admin login → dashboard.
 *
 * Verifies the critical entry path end-to-end against a live backend: the login
 * form authenticates a seeded super admin and lands on the authenticated app.
 * Credentials match the dev seed (db/seed/seed.ts defaults).
 */

import { test, expect } from '@playwright/test';

const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'admin@agentcms.local';
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'admin12345';

test('admin can log in and reach the app', async ({ page }) => {
  await page.goto('/');

  // Unauthenticated users are routed to the login page.
  await expect(page.getByTestId('login-page')).toBeVisible();

  await page.getByTestId('login-email').fill(EMAIL);
  await page.getByTestId('login-password').fill(PASSWORD);
  await page.getByTestId('login-submit').click();

  // After sign-in the login card is gone (redirected into the app).
  await expect(page.getByTestId('login-page')).toBeHidden();
});

test('wrong password shows an error and stays on login', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('login-email').fill(EMAIL);
  await page.getByTestId('login-password').fill('wrong-password');
  await page.getByTestId('login-submit').click();

  await expect(page.getByTestId('login-error')).toBeVisible();
  await expect(page.getByTestId('login-page')).toBeVisible();
});
