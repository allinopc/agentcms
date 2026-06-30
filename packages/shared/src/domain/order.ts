/**
 * Order domain logic (shared by server + admin).
 *
 * Pure, DB-free helpers for the order payment-status state machine. Keeping the
 * transition table here means the server validates every status change against
 * a single source of truth and the admin UI can preview which actions are legal
 * without duplicating the rules.
 *
 * Transitions (design document section 5):
 *  - pending  → paid (payment success / manual confirm) | closed (manual close
 *    or timeout) | failed (payment failure)
 *  - failed   → pending (retry) | closed
 *  - paid     → refunded
 *  - closed / refunded are terminal.
 */

import { OrderStatus } from './enums.js';

/** Legal next statuses keyed by current status. */
export const ORDER_TRANSITIONS: Record<string, readonly OrderStatus[]> = {
  [OrderStatus.Pending]: [
    OrderStatus.Paid,
    OrderStatus.Closed,
    OrderStatus.Failed,
  ],
  [OrderStatus.Failed]: [OrderStatus.Pending, OrderStatus.Closed],
  [OrderStatus.Paid]: [OrderStatus.Refunded],
  [OrderStatus.Closed]: [],
  [OrderStatus.Refunded]: [],
};

/** True when an order in `from` may move to `to`. */
export function canTransitionOrder(from: string, to: string): boolean {
  const allowed = ORDER_TRANSITIONS[from];
  if (!allowed) return false;
  return (allowed as readonly string[]).includes(to);
}

/** True when the status admits no further transitions. */
export function isTerminalOrderStatus(status: string): boolean {
  const allowed = ORDER_TRANSITIONS[status];
  return allowed !== undefined && allowed.length === 0;
}

/** Statuses an order may still be paid from (drives payment confirmation). */
export function isPayableOrderStatus(status: string): boolean {
  return canTransitionOrder(status, OrderStatus.Paid);
}
