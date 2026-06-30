/**
 * Payment callbacks (Phase 4, design document section 9.4).
 *
 * Append-only log of raw inbound provider callbacks (webhooks). Recorded BEFORE
 * the payment is processed so every notification is auditable even if
 * processing later fails. `(platform, platform_txn_id)` is unique — the payment
 * service treats a duplicate insert as an already-seen callback and skips
 * re-processing, giving callback idempotency at the storage layer.
 *
 * Tenant-scoped via `tenant_id`. `order_id` is nullable because a malformed or
 * unmatched callback may not resolve to a known order.
 */

import {
  pgTable,
  text,
  uuid,
  jsonb,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { primaryId, createdAt } from './_shared.js';
import { tenants } from './tenants.js';

export const paymentCallbacks = pgTable(
  'payment_callbacks',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** Resolved order id (null when the callback could not be matched). */
    orderId: uuid('order_id'),
    /** manual | wechat_pay | alipay | stripe */
    platform: text('platform').notNull(),
    /** Provider transaction id used as the idempotency key. */
    platformTxnId: text('platform_txn_id').notNull(),
    /** Raw callback payload. */
    payload: jsonb('payload').$type<Record<string, unknown>>(),
    /** Processing result: processed | duplicate | error. */
    result: text('result').notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index('payment_callbacks_tenant_idx').on(table.tenantId),
    index('payment_callbacks_order_idx').on(table.orderId),
    uniqueIndex('payment_callbacks_platform_txn_unique').on(
      table.platform,
      table.platformTxnId,
    ),
  ],
);

export type PaymentCallback = typeof paymentCallbacks.$inferSelect;
export type NewPaymentCallback = typeof paymentCallbacks.$inferInsert;
