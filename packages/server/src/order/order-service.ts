/**
 * Order service (Phase 4, design document section 5).
 *
 * Creates and transitions orders for site users. The product (membership plan
 * or paid content) name + amount are snapshotted at creation so later edits
 * never rewrite history. Status changes go through the shared order state
 * machine (`canTransitionOrder`); an illegal transition throws ConflictError.
 *
 * Payment success drives `markPaid` (called by the payment service); admins may
 * `close`, `remark`, or `refund`. All operations are tenant-scoped; cross-tenant
 * ids resolve to 404. An injectable clock keeps tests deterministic.
 */

import { eq, and, desc } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { OrderStatus, ProductType, canTransitionOrder } from '@agentcms/shared';
import type { Database, DbExecutor } from '../db/client.js';
import { orders, type Order } from '../db/schema/index.js';
import {
  ValidationError,
  NotFoundError,
  ConflictError,
} from '../errors/app-error.js';

const VALID_PRODUCT_TYPES = new Set<string>(Object.values(ProductType));

export interface CreateOrderInput {
  tenantId: string;
  userId: string;
  productType: string;
  productId: string;
  productName: string;
  amountCents: number;
  currency?: string;
  paymentMethod?: string | null;
}

export interface OrderService {
  /** Creates a pending order with a snapshotted product name + amount. */
  create(input: CreateOrderInput): Promise<Order>;
  /** Lists orders for the tenant (newest first), optionally filtered. */
  list(
    tenantId: string,
    filter?: { status?: string; userId?: string },
  ): Promise<Order[]>;
  /** Fetches one order, tenant-scoped (undefined when missing/cross-tenant). */
  getById(tenantId: string, id: string): Promise<Order | undefined>;
  /**
   * Reads an order FOR UPDATE inside a caller's transaction so concurrent
   * payment paths (gateway webhook vs manual confirm) serialize on the row.
   * Returns undefined when missing/cross-tenant.
   */
  getByIdForUpdate(
    tx: DbExecutor,
    tenantId: string,
    id: string,
  ): Promise<Order | undefined>;
  /**
   * Transitions an order to `paid` (payment success / manual confirm). Pass a
   * transaction executor to enlist in the caller's payment transaction.
   */
  markPaid(tenantId: string, id: string, tx?: DbExecutor): Promise<Order>;
  /** Closes a pending/failed order (manual close or timeout). */
  close(tenantId: string, id: string): Promise<Order>;
  /** Marks a pending order failed (payment failure). */
  markFailed(tenantId: string, id: string, tx?: DbExecutor): Promise<Order>;
  /** Refunds a paid order. */
  refund(tenantId: string, id: string): Promise<Order>;
  /** Sets the admin remark on an order. */
  setRemark(tenantId: string, id: string, remark: string): Promise<Order>;
}

export interface CreateOrderServiceOptions {
  db: Database;
  /** Injectable clock (Date) for deterministic tests. */
  now?: () => Date;
}

/** Generates a per-tenant-unique, human-readable order number. */
function generateOrderNo(now: Date): string {
  const ts =
    now.getUTCFullYear().toString() +
    String(now.getUTCMonth() + 1).padStart(2, '0') +
    String(now.getUTCDate()).padStart(2, '0') +
    String(now.getUTCHours()).padStart(2, '0') +
    String(now.getUTCMinutes()).padStart(2, '0') +
    String(now.getUTCSeconds()).padStart(2, '0');
  const rand = randomUUID().slice(0, 8);
  return `ORD-${ts}-${rand}`;
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  );
}

export function createOrderService(
  options: CreateOrderServiceOptions,
): OrderService {
  const { db } = options;
  const now = options.now ?? (() => new Date());

  /** Loads a tenant-scoped order or throws NotFoundError. */
  async function loadOrThrow(
    exec: DbExecutor,
    tenantId: string,
    id: string,
  ): Promise<Order> {
    const [row] = await exec
      .select()
      .from(orders)
      .where(and(eq(orders.id, id), eq(orders.tenantId, tenantId)))
      .limit(1);
    if (!row) throw new NotFoundError('Order not found');
    return row;
  }

  /** Applies a validated status transition + extra patch fields. */
  async function transition(
    tenantId: string,
    id: string,
    to: OrderStatus,
    extra: Record<string, unknown> = {},
    // When true, a no-op (already in `to`) returns the order unchanged instead
    // of erroring — used for payment-driven markPaid where a duplicate gateway
    // callback must stay idempotent. Admin actions (close/refund/fail) pass
    // false so re-closing a closed order is a 409, not a silent success.
    idempotent = false,
    // Executor to run on: a transaction when the caller is mid-transaction
    // (payment success), else the root db.
    exec: DbExecutor = db,
  ): Promise<Order> {
    const order = await loadOrThrow(exec, tenantId, id);
    if (order.status === to) {
      if (idempotent) return order;
      throw new ConflictError(`Order is already ${to}`);
    }
    if (!canTransitionOrder(order.status, to)) {
      throw new ConflictError(
        `Cannot transition order from ${order.status} to ${to}`,
      );
    }
    const [row] = await exec
      .update(orders)
      .set({ status: to, updatedAt: now(), ...extra })
      .where(and(eq(orders.id, id), eq(orders.tenantId, tenantId)))
      .returning();
    return row!;
  }

  return {
    async create(input) {
      const details: Record<string, string[]> = {};
      if (!VALID_PRODUCT_TYPES.has(input.productType)) {
        details.productType = ['invalid'];
      }
      if (!input.productId) details.productId = ['required'];
      if (!input.productName?.trim()) details.productName = ['required'];
      if (!Number.isInteger(input.amountCents) || input.amountCents < 0) {
        details.amountCents = ['invalid'];
      }
      if (Object.keys(details).length > 0) {
        throw new ValidationError('Invalid order payload', details);
      }

      const createdAt = now();
      // Retry once on the (rare) order-no collision before surfacing.
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const [row] = await db
            .insert(orders)
            .values({
              tenantId: input.tenantId,
              orderNo: generateOrderNo(createdAt),
              userId: input.userId,
              productType: input.productType,
              productId: input.productId,
              productName: input.productName.trim(),
              amountCents: input.amountCents,
              currency: input.currency ?? 'CNY',
              paymentMethod: input.paymentMethod ?? null,
              status: OrderStatus.Pending,
            })
            .returning();
          return row!;
        } catch (err) {
          if (isUniqueViolation(err) && attempt === 0) continue;
          throw err;
        }
      }
      // Unreachable: the loop either returns or throws.
      throw new ConflictError('Failed to allocate an order number');
    },

    async list(tenantId, filter = {}) {
      const conds = [eq(orders.tenantId, tenantId)];
      if (filter.status) conds.push(eq(orders.status, filter.status));
      if (filter.userId) conds.push(eq(orders.userId, filter.userId));
      return db
        .select()
        .from(orders)
        .where(and(...conds))
        .orderBy(desc(orders.createdAt));
    },

    getById(tenantId, id) {
      return db
        .select()
        .from(orders)
        .where(and(eq(orders.id, id), eq(orders.tenantId, tenantId)))
        .limit(1)
        .then((rows) => rows[0]);
    },

    getByIdForUpdate(tx, tenantId, id) {
      return tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, id), eq(orders.tenantId, tenantId)))
        .for('update')
        .limit(1)
        .then((rows) => rows[0]);
    },

    markPaid(tenantId, id, tx) {
      return transition(
        tenantId,
        id,
        OrderStatus.Paid,
        { paidAt: now() },
        true,
        tx ?? db,
      );
    },

    close(tenantId, id) {
      return transition(tenantId, id, OrderStatus.Closed, { closedAt: now() });
    },

    markFailed(tenantId, id, tx) {
      return transition(
        tenantId,
        id,
        OrderStatus.Failed,
        {},
        false,
        tx ?? db,
      );
    },

    refund(tenantId, id) {
      return transition(tenantId, id, OrderStatus.Refunded);
    },

    async setRemark(tenantId, id, remark) {
      await loadOrThrow(db, tenantId, id);
      const [row] = await db
        .update(orders)
        .set({ remark, updatedAt: now() })
        .where(and(eq(orders.id, id), eq(orders.tenantId, tenantId)))
        .returning();
      return row!;
    },
  };
}
