/**
 * Orders (Phase 4, design document section 5).
 *
 * One row per purchase intent of a site user. The order snapshots the product
 * (membership plan or paid content) name + amount at creation time so later
 * plan/price edits never rewrite historical orders. Status follows the shared
 * order state machine (pending → paid/closed/failed, paid → refunded). Currency
 * is stored per-order (design constraint: Stripe handles conversion).
 *
 * `product_id` is not FK-constrained — a product (plan/content) may be deleted
 * while its historical orders must survive. Tenant-scoped via `tenant_id`.
 */

import {
  pgTable,
  text,
  uuid,
  integer,
  timestamp,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { primaryId, createdAt, updatedAt } from './_shared.js';
import { tenants } from './tenants.js';
import { frontendUsers } from './frontend-users.js';
import { OrderStatus } from '@agentcms/shared';

export const orders = pgTable(
  'orders',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    /** Human-readable order number (unique per tenant). */
    orderNo: text('order_no').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => frontendUsers.id, { onDelete: 'cascade' }),
    /** membership_plan | paid_content */
    productType: text('product_type').notNull(),
    /** Target product id (plan id or content entry id); not FK-constrained. */
    productId: uuid('product_id').notNull(),
    /** Product name snapshot at order creation. */
    productName: text('product_name').notNull(),
    /** Amount in minor units (cents). */
    amountCents: integer('amount_cents').notNull(),
    /** ISO 4217 currency code (e.g. CNY, USD). */
    currency: text('currency').notNull().default('CNY'),
    /** manual | wechat_pay | alipay | stripe (chosen at creation, may be null). */
    paymentMethod: text('payment_method'),
    /** pending | paid | closed | refunded | failed */
    status: text('status').notNull().default(OrderStatus.Pending),
    /** Admin remark / note on the order. */
    remark: text('remark'),
    paidAt: timestamp('paid_at', { withTimezone: true, mode: 'date' }),
    closedAt: timestamp('closed_at', { withTimezone: true, mode: 'date' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('orders_tenant_idx').on(table.tenantId),
    index('orders_user_idx').on(table.userId),
    uniqueIndex('orders_tenant_order_no_unique').on(
      table.tenantId,
      table.orderNo,
    ),
  ],
);

export type Order = typeof orders.$inferSelect;
export type NewOrder = typeof orders.$inferInsert;
