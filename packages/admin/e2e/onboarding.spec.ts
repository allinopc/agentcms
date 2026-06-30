/**
 * Onboarding (Agent 接入助手) E2E (smoke).
 *
 * Drives the 3-step agent-onboarding wizard with a real browser: pick a scope,
 * advance, name a key, create it, and confirm a key string is produced. The
 * seed creates a default site, so the wizard (not the empty state) renders.
 */

import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test('onboarding wizard creates an agent API key', async ({ page }) => {
  await login(page);
  await page.goto('/onboarding');

  // Step 1: the scope checklist is shown; pick at least one scope to advance.
  const scope = page.getByTestId('wizard-scope');
  await expect(scope).toBeVisible();
  await scope.getByRole('checkbox').first().check();
  await page.getByTestId('wizard-next-1').click();

  // Step 2: name the key and create it.
  await page.getByTestId('wizard-key-name').fill(`e2e-key-${Date.now()}`);
  await page.getByTestId('wizard-create-key').click();

  // Step 3: the generated key (and its config snippet) are shown.
  await expect(page.getByTestId('wizard-created-key')).toBeVisible();
  await expect(page.getByTestId('wizard-config')).toBeVisible();
});
