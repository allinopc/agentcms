/**
 * Per-tenant payment provider configuration (Allinpay "Shouyinbao" / SYB).
 *
 * One row per tenant holds the merchant's SYB credentials so each site can
 * accept payments under its own merchant account, configured from the admin UI
 * rather than env. Sensitive fields (private key, platform public key) are
 * stored ENCRYPTED (AES-256-GCM via secret-crypto) — never plaintext, never
 * logged (skill credential boundary). `cusid`/`appid` are merchant identifiers,
 * not secrets, so they are stored as-is for display.
 *
 * `enabled` gates whether the provider is offered at checkout. Tenant-scoped;
 * unique per tenant.
 */

import { pgTable, text, uuid, boolean, uniqueIndex } from 'drizzle-orm/pg-core';
import { primaryId, createdAt, updatedAt } from './_shared.js';
import { tenants } from './tenants.js';

export const tenantAllinpayConfigs = pgTable(
  'tenant_allinpay_configs',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** Merchant number (cusid) — identifier, not a secret. */
    cusId: text('cus_id').notNull(),
    /** Application id (appid) — identifier, not a secret. */
    appId: text('app_id').notNull(),
    /** Signature type: RSA | RSA2. */
    signType: text('sign_type').notNull().default('RSA2'),
    /** SYB gateway URL for the H5 cashier order endpoint. */
    gatewayUrl: text('gateway_url').notNull(),
    /** Merchant private key, ENCRYPTED at rest (secret-crypto v1 payload). */
    privateKeyEnc: text('private_key_enc').notNull(),
    /** Platform public key, ENCRYPTED at rest. */
    publicKeyEnc: text('public_key_enc').notNull(),
    /** Whether this provider is offered at checkout. */
    enabled: boolean('enabled').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('tenant_allinpay_configs_tenant_unique').on(table.tenantId),
  ],
);

export type TenantAllinpayConfig = typeof tenantAllinpayConfigs.$inferSelect;
export type NewTenantAllinpayConfig =
  typeof tenantAllinpayConfigs.$inferInsert;
