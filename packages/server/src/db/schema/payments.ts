/**
 * Payments (Phase 4, design document section 5/9.4).
 *
 * One row per payment attempt against an order through a provider. A succeeded
 * payment drives the order to `paid` and triggers entitlement grant. The
 * `platform_txn_id` is the provider's transaction id; `(platform, platform_txn_id)`
 * is unique so a replayed provider callback can never create a duplicate
 * payment. `raw_callback` stores the provider payload for audit.
 *
 * Tenant-scoped via `tenant_id`; `order_id` cascades from orders.
 */

import {
  pgTable,
  text,
  uuid,
  integer,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { primaryId, createdAt, updatedAt } from './_shared.js';
import { tenants } from './tenants.js';
import { orders } from './orders.js';
import { PaymentStatus } from '@agentcms/shared';

export const payments = pgTable(
  'payments',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    /** manual | wechat_pay | alipay | stripe */
    platform: text('platform').notNull(),
    /** Provider transaction id (null for a not-yet-confirmed attempt). */
    platformTxnId: text('platform_txn_id'),
    /** Amount in minor units (cents). */
    amountCents: integer('amount_cents').notNull(),
    currency: text('currency').notNull().default('CNY'),
    /** pending | succeeded | failed */
    status: text('status').notNull().default(PaymentStatus.Pending),
    /** Raw provider callback payload (audit). */
    rawCallback: jsonb('raw_callback').$type<Record<string, unknown>>(),
    paidAt: timestamp('paid_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('payments_tenant_idx').on(table.tenantId),
    index('payments_order_idx').on(table.orderId),
    // Idempotency guard: one payment per (platform, provider txn id).
    uniqueIndex('payments_platform_txn_unique').on(
      table.platform,
      table.platformTxnId,
    ),
  ],
);

export type Payment = typeof payments.$inferSelect;
export type NewPayment = typeof payments.$inferInsert;
