/**
 * Payment service (Phase 4, design document section 5).
 *
 * Owns the payment side of the order flow:
 *  - initiate: records a pending payment row and asks the provider to start a
 *    payment (manual returns a pending intent with no webhook).
 *  - confirmManual: an admin confirms a manual payment by hand → payment
 *    succeeded, order → paid, entitlement granted.
 *  - handleCallback: processes an inbound provider callback idempotently. The
 *    raw callback is logged first; a duplicate (same platform + txn id) is
 *    recognized at the storage layer and skipped, so a replayed webhook never
 *    grants an entitlement twice.
 *
 * Entitlement on success: membership_plan → memberships.grant (the same path an
 * admin grant uses); paid_content → the paid order itself is the entitlement
 * (the access layer reads paid orders, no separate table). A payment success
 * applied to an already-paid order is a no-op (no double grant).
 */

import { eq, and, desc } from 'drizzle-orm';
import {
  ProductType,
  OrderStatus,
  PaymentStatus,
  isPayableOrderStatus,
} from '@agentcms/shared';
import type { Database, DbExecutor } from '../db/client.js';
import {
  orders,
  payments,
  paymentCallbacks,
  type Order,
  type Payment,
} from '../db/schema/index.js';
import { NotFoundError, ConflictError } from '../errors/app-error.js';
import type { OrderService } from '../order/order-service.js';
import type { MembershipService } from '../membership/membership-service.js';
import type {
  ParsedCallback,
  ProviderRegistry,
  PaymentProvider,
} from './payment-provider.js';

export interface InitiatePaymentInput {
  tenantId: string;
  orderId: string;
  platform: string;
}

export interface CallbackResult {
  /** True when this callback was a replay of one already processed. */
  duplicate: boolean;
  /** True when the callback (or its first occurrence) marked the order paid. */
  granted: boolean;
  /** True when a signature-valid callback's amount did not match the order. */
  amountMismatch?: boolean;
}

export interface PaymentService {
  /** Starts a payment for an order; records a pending payment row. */
  initiate(input: InitiatePaymentInput): Promise<{
    payment: Payment;
    redirectUrl?: string;
  }>;
  /** Admin manual confirmation: order → paid + entitlement granted. */
  confirmManual(input: {
    tenantId: string;
    orderId: string;
    platformTxnId?: string;
  }): Promise<Order>;
  /** Processes a parsed provider callback idempotently. */
  handleCallback(input: {
    tenantId: string;
    platform: string;
    parsed: ParsedCallback;
    payload: Record<string, unknown>;
  }): Promise<CallbackResult>;
}

export interface CreatePaymentServiceOptions {
  db: Database;
  orders: OrderService;
  memberships: MembershipService;
  providers: ProviderRegistry;
  /**
   * Optional resolver for tenant-scoped providers (e.g. Allinpay, whose
   * credentials are per-tenant). Returns a live provider, or null to fall back
   * to the static process-level registry. Lets one backend serve many merchants.
   */
  resolveProvider?: (
    tenantId: string,
    platform: string,
  ) => Promise<PaymentProvider | null>;
  now?: () => Date;
}

function isUniqueViolation(err: unknown): boolean {
  // Drizzle wraps the driver error; the pg code may be on the error itself or
  // on its `cause`. Check both so the idempotency guard is reliable.
  const codeOf = (e: unknown): unknown =>
    typeof e === 'object' && e !== null && 'code' in e
      ? (e as { code?: unknown }).code
      : undefined;
  if (codeOf(err) === '23505') return true;
  const cause =
    typeof err === 'object' && err !== null && 'cause' in err
      ? (err as { cause?: unknown }).cause
      : undefined;
  return codeOf(cause) === '23505';
}

export function createPaymentService(
  options: CreatePaymentServiceOptions,
): PaymentService {
  const { db, orders, memberships, providers } = options;
  const now = options.now ?? (() => new Date());

  function providerFor(platform: string) {
    const provider = providers[platform];
    if (!provider) {
      throw new ConflictError(`Unknown payment platform: ${platform}`);
    }
    return provider;
  }

  /**
   * Resolves the provider for a payment: a tenant-scoped provider (e.g.
   * Allinpay) takes precedence; otherwise the static process-level registry.
   */
  async function resolveProviderFor(tenantId: string, platform: string) {
    if (options.resolveProvider) {
      const dynamic = await options.resolveProvider(tenantId, platform);
      if (dynamic) return dynamic;
    }
    return providerFor(platform);
  }

  /** Grants the entitlement an order confers once it is paid. */
  async function grantEntitlement(
    order: Order,
    tx: DbExecutor,
  ): Promise<void> {
    if (order.productType === ProductType.MembershipPlan) {
      // productId is the plan id; reuse the membership grant path.
      await memberships.grant({
        tenantId: order.tenantId,
        userId: order.userId,
        planId: order.productId,
        tx,
      });
    }
    // paid_content: the paid order row IS the entitlement; the access layer
    // checks for a paid order against the content id. Nothing to write here.
  }

  /**
   * Marks an order paid + records its payment as succeeded + grants the
   * entitlement — atomically, on the caller's transaction. Locks the order row
   * FOR UPDATE and re-checks payability (and the callback amount) under the
   * lock, so a concurrent webhook + manual confirm (or two gateway retries)
   * serialize: the first grants, the rest see a non-payable order and skip.
   * Throwing rolls back the whole unit — including any idempotency row written
   * earlier in the same transaction — so a provider retry can recover instead
   * of being stranded by a half-applied success.
   *
   * Returns `{ granted: false }` when the order is no longer payable, and
   * `{ granted: false, amountMismatch: true }` when the verified callback's
   * amount disagrees with the order (no writes, no grant).
   */
  async function applyPaymentSuccess(
    tx: DbExecutor,
    tenantId: string,
    orderId: string,
    platform: string,
    platformTxnId: string | undefined,
    opts: {
      expectedAmountCents?: number;
      rawCallback?: Record<string, unknown>;
    } = {},
  ): Promise<{ granted: boolean; amountMismatch?: boolean }> {
    // Lock the order row so concurrent payment paths serialize on it.
    const order = await orders.getByIdForUpdate(tx, tenantId, orderId);
    if (!order) throw new NotFoundError('Order not found');
    if (!isPayableOrderStatus(order.status)) return { granted: false };

    // Amount reconciliation under the lock: a signature-valid callback can
    // still carry an amount that doesn't match (a tampered/underpaid notify, or
    // a gateway mismatch). Granting on a 1-cent "paid" notify for a $19.90
    // order is a money bug, so refuse when the reported amount disagrees. Only
    // enforced when the caller actually parsed an amount.
    if (
      typeof opts.expectedAmountCents === 'number' &&
      opts.expectedAmountCents !== order.amountCents
    ) {
      return { granted: false, amountMismatch: true };
    }

    const at = now();
    // Record (or upsert) the payment row as succeeded.
    await tx
      .insert(payments)
      .values({
        tenantId: order.tenantId,
        orderId: order.id,
        platform,
        platformTxnId: platformTxnId ?? null,
        amountCents: order.amountCents,
        currency: order.currency,
        status: PaymentStatus.Succeeded,
        rawCallback: opts.rawCallback ?? null,
        paidAt: at,
      })
      .onConflictDoNothing();

    await orders.markPaid(order.tenantId, order.id, tx);
    await grantEntitlement(order, tx);
    return { granted: true };
  }

  return {
    async initiate({ tenantId, orderId, platform }) {
      const provider = await resolveProviderFor(tenantId, platform);
      const order = await orders.getById(tenantId, orderId);
      if (!order) throw new NotFoundError('Order not found');
      if (!isPayableOrderStatus(order.status)) {
        throw new ConflictError(
          `Order is not payable in status ${order.status}`,
        );
      }

      const result = await provider.createPayment({
        orderId: order.id,
        orderNo: order.orderNo,
        amountCents: order.amountCents,
        currency: order.currency,
        tenantId: order.tenantId,
      });

      const [payment] = await db
        .insert(payments)
        .values({
          tenantId,
          orderId: order.id,
          platform,
          platformTxnId: result.platformTxnId ?? null,
          amountCents: order.amountCents,
          currency: order.currency,
          status: PaymentStatus.Pending,
        })
        .returning();

      return { payment: payment!, redirectUrl: result.redirectUrl };
    },

    async confirmManual({ tenantId, orderId, platformTxnId }) {
      // The order is read + payability-checked under a row lock inside
      // applyPaymentSuccess's transaction, so a manual confirm racing a real
      // gateway webhook can't both grant.
      const order = await orders.getById(tenantId, orderId);
      if (!order) throw new NotFoundError('Order not found');
      if (!isPayableOrderStatus(order.status)) {
        throw new ConflictError(
          `Order is not payable in status ${order.status}`,
        );
      }
      await db.transaction((tx) =>
        applyPaymentSuccess(tx, tenantId, orderId, 'manual', platformTxnId, {}),
      );
      // Re-read to return the updated order.
      const updated = await orders.getById(tenantId, orderId);
      return updated!;
    },

    async handleCallback({ tenantId, platform, parsed, payload }) {
      // The whole callback is one transaction: the idempotency row, the payment
      // row, markPaid, and the entitlement grant commit together or not at all.
      // This is the key recovery property — if the grant throws (e.g. the plan
      // was disabled between order creation and payment), the dedup row rolls
      // back too, so the provider's retry is reprocessed instead of being
      // permanently answered "duplicate, not granted".
      try {
        return await db.transaction(async (tx) => {
          // Log the raw callback; the unique (platform, txn) index gives us
          // idempotency — a replay collides and is recognized as a duplicate.
          await tx.insert(paymentCallbacks).values({
            tenantId,
            orderId: parsed.orderId,
            platform,
            platformTxnId: parsed.platformTxnId,
            payload,
            result: 'processed',
          });

          if (!parsed.success) {
            // Failed payment: record the (non-duplicate) callback and move a
            // still-payable order to `failed` so it stops looking payable
            // (otherwise it lingers as `pending` forever). Guarded by a locked
            // read so we never try to fail an already-paid/terminal order.
            const order = await orders.getByIdForUpdate(
              tx,
              tenantId,
              parsed.orderId,
            );
            if (order && isPayableOrderStatus(order.status)) {
              await orders.markFailed(tenantId, parsed.orderId, tx);
            }
            return { duplicate: false, granted: false };
          }

          const { granted, amountMismatch } = await applyPaymentSuccess(
            tx,
            tenantId,
            parsed.orderId,
            platform,
            parsed.platformTxnId,
            { expectedAmountCents: parsed.amountCents, rawCallback: payload },
          );
          return { duplicate: false, granted, amountMismatch };
        });
      } catch (err) {
        if (isUniqueViolation(err)) {
          return { duplicate: true, granted: false };
        }
        throw err;
      }
    },
  };
}

/**
 * Returns whether a user holds a paid order for a piece of paid content.
 * The paid order is the entitlement (no separate table). Tenant-scoped.
 */
export async function hasPaidForContent(
  db: Database,
  tenantId: string,
  userId: string,
  contentId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.tenantId, tenantId),
        eq(orders.userId, userId),
        eq(orders.productType, ProductType.PaidContent),
        eq(orders.productId, contentId),
        eq(orders.status, OrderStatus.Paid),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** Lists the content ids a user has a paid order for (entitlement snapshot). */
export async function listPaidContentIds(
  db: Database,
  tenantId: string,
  userId: string,
): Promise<string[]> {
  const rows = await db
    .select({ productId: orders.productId })
    .from(orders)
    .where(
      and(
        eq(orders.tenantId, tenantId),
        eq(orders.userId, userId),
        eq(orders.productType, ProductType.PaidContent),
        eq(orders.status, OrderStatus.Paid),
      ),
    );
  return rows.map((r) => r.productId);
}

/** Lists payment rows for an order (newest first), tenant-scoped. */
export async function listPaymentsByOrder(
  db: Database,
  tenantId: string,
  orderId: string,
): Promise<Payment[]> {
  return db
    .select()
    .from(payments)
    .where(and(eq(payments.tenantId, tenantId), eq(payments.orderId, orderId)))
    .orderBy(desc(payments.createdAt));
}
