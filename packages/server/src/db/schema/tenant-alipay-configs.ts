/**
 * Per-tenant Alipay configuration.
 *
 * One row per tenant holds the merchant's Alipay credentials so each site can
 * accept payments under its own Alipay app, configured from the admin UI rather
 * than env. `appId` and `gatewayUrl` are identifiers/endpoints (not secrets);
 * the private key and platform public key are SECRETS, stored ENCRYPTED
 * (AES-256-GCM via secret-crypto) — never plaintext, never logged.
 *
 * `enabled` gates whether the provider is offered at checkout. Tenant-scoped;
 * unique per tenant.
 */

import { pgTable, text, uuid, boolean, uniqueIndex } from 'drizzle-orm/pg-core';
import { primaryId, createdAt, updatedAt } from './_shared.js';
import { tenants } from './tenants.js';

export const tenantAlipayConfigs = pgTable(
  'tenant_alipay_configs',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** Alipay app id — identifier, not a secret. */
    appId: text('app_id').notNull(),
    /** Gateway URL (sandbox or production endpoint). */
    gatewayUrl: text('gateway_url').notNull(),
    /** Merchant RSA2 private key, ENCRYPTED at rest. */
    privateKeyEnc: text('private_key_enc').notNull(),
    /** Alipay platform public key (RSA2), ENCRYPTED at rest. */
    publicKeyEnc: text('public_key_enc').notNull(),
    /** Whether this provider is offered at checkout. */
    enabled: boolean('enabled').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('tenant_alipay_configs_tenant_unique').on(table.tenantId),
  ],
);

export type TenantAlipayConfig = typeof tenantAlipayConfigs.$inferSelect;
export type NewTenantAlipayConfig = typeof tenantAlipayConfigs.$inferInsert;
