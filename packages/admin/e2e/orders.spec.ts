/**
 * Orders E2E (smoke).
 *
 * The seed creates no orders, so this asserts the page loads for an authed
 * admin and the status filter control is present. Rich assertions (confirm /
 * close an order) need a seeded or API-created order first — add when an order
 * factory exists. See README "Default seed credentials".
 */

import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('orders page loads with its status filter', async ({ page }) => {
  await login(page);
  await page.goto('/orders');
  await expect(page.getByTestId('order-status-filter')).toBeVisible();
});
