/**
 * Critical-path E2E (part 1): the access/money mutations that hurt most if they
 * break on an OSS payment CMS. Real browser clicks against a live backend:
 *
 *  - membership plan: create -> appears in table -> delete -> gone
 *  - agent API key:    create with a scope -> key shown -> disable
 *
 * Slugs/names carry a timestamp so the spec is rerunnable without a DB reset.
 * Relies on the seeded super admin + auto-selected site.
 */

import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test.beforeEach(async ({ page }) => {
  await login(page);
});

// antd Modal's OK button is the primary button in the modal footer.
const modalOk = (page: import('@playwright/test').Page) =>
  page.locator('.ant-modal-footer .ant-btn-primary').last();

test('membership plan: create then delete', async ({ page }) => {
  const stamp = Date.now();
  const planName = `E2E Plan ${stamp}`;
  const planSlug = `e2e-plan-${stamp}`;

  await page.goto('/membership-plans');
  await page.getByTestId('new-plan-button').click();
  await page.getByTestId('plan-name-input').fill(planName);
  await page.getByTestId('plan-slug-input').fill(planSlug);
  await page.getByTestId('plan-type-select').click();
  await page.locator('.ant-select-item-option').first().click();
  await modalOk(page).click();

  // New plan shows up in the table.
  const row = page
    .getByTestId('plan-name')
    .filter({ hasText: planName });
  await expect(row).toBeVisible();

  // Delete it via the row's Popconfirm.
  await page
    .locator('tr', { has: row })
    .getByTestId('delete-plan')
    .click();
  // Popconfirm confirm button (primary) — scoped to the open popconfirm.
  await page.locator('.ant-popconfirm .ant-btn-primary').click();

  await expect(
    page.getByTestId('plan-name').filter({ hasText: planName }),
  ).toHaveCount(0);
});

test('agent API key: create with a scope, then disable', async ({ page }) => {
  const stamp = Date.now();
  const keyName = `e2e-key-${stamp}`;

  await page.goto('/api-keys');
  await page.getByTestId('new-key').click();
  await page.getByTestId('key-name-input').fill(keyName);
  // Pick the first scope in the checkbox group.
  await page
    .getByTestId('key-scope')
    .getByRole('checkbox')
    .first()
    .check();
  await modalOk(page).click();

  // The one-time plaintext key is revealed.
  await expect(page.getByTestId('created-key')).toBeVisible();
  // Close the reveal modal (its OK button).
  await modalOk(page).click();

  // The new key is listed; disable it via its Popconfirm.
  const row = page.getByTestId('key-name').filter({ hasText: keyName });
  await expect(row).toBeVisible();
  await page.locator('tr', { has: row }).getByTestId('disable-key').click();
  await page.locator('.ant-popconfirm .ant-btn-primary').click();

  // Row stays (disable is not delete) — smoke that the action resolved without
  // a crash; deeper state assertions live in the server integration tests.
  await expect(
    page.getByTestId('key-name').filter({ hasText: keyName }),
  ).toBeVisible();
});
