/**
 * Stripe provider parseCallback tests.
 *
 * parseCallback normalizes an already-verified Stripe event into a
 * ParsedCallback (signature verification is the route's job, tested separately
 * via the webhook guards). These are pure — no network, no real SDK calls.
 */

import { describe, it, expect } from 'vitest';
import { createStripeProvider } from './stripe-provider.js';

const provider = createStripeProvider({
  secretKey: 'sk_test_dummy',
  successUrl: 'https://x/success',
  cancelUrl: 'https://x/cancel',
});

describe('stripe provider parseCallback', () => {
  it('maps checkout.session.completed to a successful paid callback', () => {
    const parsed = provider.parseCallback({
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_123',
          payment_intent: 'pi_abc',
          amount_total: 1999,
          metadata: { orderId: 'o1', tenantId: 't1' },
        },
      },
    });
    expect(parsed.success).toBe(true);
    expect(parsed.orderId).toBe('o1');
    expect(parsed.tenantId).toBe('t1');
    expect(parsed.platformTxnId).toBe('pi_abc');
    expect(parsed.amountCents).toBe(1999);
  });

  it('treats an unrelated event as not successful', () => {
    const parsed = provider.parseCallback({
      type: 'payment_intent.payment_failed',
      data: {
        object: { id: 'pi_x', metadata: { orderId: 'o2', tenantId: 't2' } },
      },
    });
    expect(parsed.success).toBe(false);
    expect(parsed.orderId).toBe('o2');
  });

  it('falls back to the object id when there is no payment_intent', () => {
    const parsed = provider.parseCallback({
      type: 'payment_intent.succeeded',
      data: { object: { id: 'pi_direct', amount: 500, metadata: {} } },
    });
    expect(parsed.success).toBe(true);
    expect(parsed.platformTxnId).toBe('pi_direct');
    expect(parsed.orderId).toBe(''); // no metadata → empty, route will skip
  });
});
