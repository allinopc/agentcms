/**
 * Shared E2E helpers.
 *
 * `login` drives the real login form (seeded super admin) and waits until the
 * SiteSwitcher has auto-selected a site — content/model/order pages render an
 * empty state until `currentSiteId` is set, so specs must not act before then.
 * currentSiteId is persisted to localStorage, so subsequent `page.goto` calls
 * survive the reload.
 */

import { type Page, expect } from '@playwright/test';

const EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'admin@agentcms.local';
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'admin12345';

export async function login(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByTestId('login-page').waitFor();
  await page.getByTestId('login-email').fill(EMAIL);
  await page.getByTestId('login-password').fill(PASSWORD);
  await page.getByTestId('login-submit').click();

  // Redirected into the app: login card gone.
  await expect(page.getByTestId('login-page')).toBeHidden();

  // SiteSwitcher auto-selects the first accessible site once it loads; wait for
  // the persisted selection before any tenant-scoped navigation.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const raw = localStorage.getItem('agentcms-admin-session');
        return raw ? (JSON.parse(raw)?.state?.currentSiteId ?? null) : null;
      }),
    )
    .toBeTruthy();
}
