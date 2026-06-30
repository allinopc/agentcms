/**
 * Order state-machine unit tests (pure, no DB).
 *
 * Verifies the transition table is the single source of truth: legal moves are
 * allowed, illegal moves rejected, and terminal/payable predicates agree with
 * the table.
 */

import { describe, it, expect } from 'vitest';
import { OrderStatus } from './enums.js';
import {
  canTransitionOrder,
  isTerminalOrderStatus,
  isPayableOrderStatus,
} from './order.js';

describe('canTransitionOrder', () => {
  it('allows pending → paid/closed/failed', () => {
    expect(canTransitionOrder(OrderStatus.Pending, OrderStatus.Paid)).toBe(
      true,
    );
    expect(canTransitionOrder(OrderStatus.Pending, OrderStatus.Closed)).toBe(
      true,
    );
    expect(canTransitionOrder(OrderStatus.Pending, OrderStatus.Failed)).toBe(
      true,
    );
  });

  it('allows failed → pending (retry) / closed', () => {
    expect(canTransitionOrder(OrderStatus.Failed, OrderStatus.Pending)).toBe(
      true,
    );
    expect(canTransitionOrder(OrderStatus.Failed, OrderStatus.Closed)).toBe(
      true,
    );
  });

  it('allows paid → refunded only', () => {
    expect(canTransitionOrder(OrderStatus.Paid, OrderStatus.Refunded)).toBe(
      true,
    );
    expect(canTransitionOrder(OrderStatus.Paid, OrderStatus.Closed)).toBe(
      false,
    );
    expect(canTransitionOrder(OrderStatus.Paid, OrderStatus.Pending)).toBe(
      false,
    );
  });

  it('rejects transitions out of terminal states', () => {
    expect(canTransitionOrder(OrderStatus.Closed, OrderStatus.Paid)).toBe(
      false,
    );
    expect(canTransitionOrder(OrderStatus.Refunded, OrderStatus.Paid)).toBe(
      false,
    );
  });

  it('rejects an unknown from-status', () => {
    expect(canTransitionOrder('bogus', OrderStatus.Paid)).toBe(false);
  });
});

describe('isTerminalOrderStatus', () => {
  it('treats closed and refunded as terminal', () => {
    expect(isTerminalOrderStatus(OrderStatus.Closed)).toBe(true);
    expect(isTerminalOrderStatus(OrderStatus.Refunded)).toBe(true);
  });

  it('treats pending/paid/failed as non-terminal', () => {
    expect(isTerminalOrderStatus(OrderStatus.Pending)).toBe(false);
    expect(isTerminalOrderStatus(OrderStatus.Paid)).toBe(false);
    expect(isTerminalOrderStatus(OrderStatus.Failed)).toBe(false);
  });
});

describe('isPayableOrderStatus', () => {
  it('is payable from pending and failed, not from paid/terminal', () => {
    expect(isPayableOrderStatus(OrderStatus.Pending)).toBe(true);
    expect(isPayableOrderStatus(OrderStatus.Failed)).toBe(false);
    expect(isPayableOrderStatus(OrderStatus.Paid)).toBe(false);
    expect(isPayableOrderStatus(OrderStatus.Closed)).toBe(false);
  });
});
