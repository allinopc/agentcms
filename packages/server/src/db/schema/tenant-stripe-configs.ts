/**
 * Per-tenant Stripe configuration.
 *
 * One row per tenant holds the merchant's Stripe credentials so each site can
 * accept card payments under its own Stripe account, configured from the admin
 * UI rather than env. Both fields are SECRETS, stored ENCRYPTED (AES-256-GCM
 * via secret-crypto) — never plaintext, never logged.
 *
 * `enabled` gates whether the provider is offered at checkout. Tenant-scoped;
 * unique per tenant.
 */

import { pgTable, text, uuid, boolean, uniqueIndex } from 'drizzle-orm/pg-core';
import { primaryId, createdAt, updatedAt } from './_shared.js';
import { tenants } from './tenants.js';

export const tenantStripeConfigs = pgTable(
  'tenant_stripe_configs',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** Secret API key (sk_...), ENCRYPTED at rest. */
    secretKeyEnc: text('secret_key_enc').notNull(),
    /** Webhook signing secret (whsec_...), ENCRYPTED at rest. */
    webhookSecretEnc: text('webhook_secret_enc').notNull(),
    /** Whether this provider is offered at checkout. */
    enabled: boolean('enabled').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('tenant_stripe_configs_tenant_unique').on(table.tenantId),
  ],
);

export type TenantStripeConfig = typeof tenantStripeConfigs.$inferSelect;
export type NewTenantStripeConfig = typeof tenantStripeConfigs.$inferInsert;
