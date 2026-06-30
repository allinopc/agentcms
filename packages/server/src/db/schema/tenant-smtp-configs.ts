/**
 * Per-tenant SMTP (email) configuration.
 *
 * One row per tenant holds the site's outbound email settings so each site can
 * send verification / password-reset / notification mail from its own mailbox,
 * configured from the admin UI rather than env. `host`/`port`/`user`/`from` are
 * connection settings; the SMTP password is a SECRET, stored ENCRYPTED
 * (AES-256-GCM via secret-crypto) — never plaintext, never logged.
 *
 * `enabled` gates whether per-site SMTP is used; when no enabled row exists the
 * server falls back to the process-level notifier (env SMTP or console).
 * Tenant-scoped; unique per tenant.
 */

import {
  pgTable,
  text,
  uuid,
  integer,
  boolean,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { primaryId, createdAt, updatedAt } from './_shared.js';
import { tenants } from './tenants.js';

export const tenantSmtpConfigs = pgTable(
  'tenant_smtp_configs',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** SMTP server host. */
    host: text('host').notNull(),
    /** SMTP server port (465 = implicit TLS, others = STARTTLS). */
    port: integer('port').notNull().default(587),
    /** SMTP auth username (may be empty for unauthenticated relay). */
    username: text('username').notNull().default(''),
    /** SMTP auth password, ENCRYPTED at rest (empty when unauthenticated). */
    passwordEnc: text('password_enc').notNull().default(''),
    /** From address for outgoing mail. */
    fromAddress: text('from_address').notNull(),
    /** Whether per-site SMTP is used (else fall back to the process notifier). */
    enabled: boolean('enabled').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('tenant_smtp_configs_tenant_unique').on(table.tenantId),
  ],
);

export type TenantSmtpConfig = typeof tenantSmtpConfigs.$inferSelect;
export type NewTenantSmtpConfig = typeof tenantSmtpConfigs.$inferInsert;
