/**
 * Content CRUD E2E.
 *
 * Drives the two creation forms against a live backend: create a content model
 * (name/slug + one text field), then create a draft entry under it. Slugs carry
 * a timestamp suffix so the spec is rerunnable without a DB reset (slugs are
 * unique per site). Relies on the seeded super admin + auto-selected site.
 */

import { test, expect } from '@playwright/test';
import { login } from './helpers.js';

test.beforeEach(async ({ page }) => {
  await login(page);
});

test('create a content model then a draft entry under it', async ({ page }) => {
  const stamp = Date.now();
  const modelSlug = `e2e-model-${stamp}`;
  const modelName = `E2E Model ${stamp}`;
  const fieldKey = 'headline';

  // --- create model ---
  await page.goto('/content-models/new');
  await page.getByTestId('model-name-input').fill(modelName);
  await page.getByTestId('model-slug-input').fill(modelSlug);

  // Add one text field (default ContentFieldType is Text via the picker).
  await page.getByTestId('add-field').click();
  await page.getByRole('textbox', { name: /fieldKey|字段键/i }).fill(fieldKey);
  await page.getByRole('textbox', { name: /fieldLabel|标签/i }).fill('Headline');
  // Field type select — pick the first concrete option (Text).
  const typeSelect = page.getByRole('combobox', { name: /fieldType|类型/i });
  await typeSelect.selectOption({ index: 1 });

  await page.getByTestId('submit-model').click();

  // Back on the model list; the new model appears.
  await expect(page).toHaveURL(/\/content-models$/);
  await expect(page.getByTestId('model-slug').filter({ hasText: modelSlug })).toBeVisible();

  // --- create draft entry under the model ---
  const entrySlug = `e2e-entry-${stamp}`;
  await page.goto('/content/new');
  await page.getByTestId('model-select').selectOption({ label: modelName });
  await page.getByTestId('entry-title-input').fill(`E2E Entry ${stamp}`);
  await page.getByTestId('entry-slug-input').fill(entrySlug);
  // Per-field input rendered for the model's text field.
  await page.getByRole('textbox', { name: `field ${fieldKey}` }).fill('Hello world');

  await page.getByTestId('submit-draft').click();

  // Redirected to the content list; the entry title shows up.
  await expect(page).toHaveURL(/\/content$/);
  await expect(
    page.getByTestId('entry-title').filter({ hasText: `E2E Entry ${stamp}` }),
  ).toBeVisible();
});

test('draft form rejects an invalid slug', async ({ page }) => {
  await page.goto('/content/new');
  await page.getByTestId('entry-title-input').fill('Bad Slug Entry');
  await page.getByTestId('entry-slug-input').fill('Not A Slug!');
  await page.getByTestId('submit-draft').click();

  // Stays on the form (client-side slug pattern rule blocks submit).
  await expect(page).toHaveURL(/\/content\/new$/);
});
