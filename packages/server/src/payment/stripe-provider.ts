/**
 * Stripe payment provider (Phase 4 sub-phase).
 *
 * `createPayment` opens a Stripe Checkout Session and returns its hosted URL as
 * the redirect target; the order id + tenant id ride along in session metadata
 * so the webhook (which carries no tenant/auth context) can resolve them back.
 *
 * `parseCallback` does NOT verify signatures — the webhook route verifies the
 * raw body with the SDK's `constructEvent` and passes the *verified* event
 * here. This provider only normalizes a verified event into a ParsedCallback.
 * Kept in its own module so the Stripe SDK import stays out of the SDK-free
 * provider abstraction.
 */

import Stripe from 'stripe';
import { PaymentPlatform } from '@agentcms/shared';
import type {
  PaymentProvider,
  ParsedCallback,
  CreatePaymentInput,
  CreatePaymentResult,
} from './payment-provider.js';

/** A Stripe event whose data we trust because the route already verified it. */
export interface VerifiedStripeEvent {
  type: string;
  data: { object: Record<string, unknown> };
}

/** Builds the Stripe provider. `successUrl`/`cancelUrl` are where Checkout
 *  redirects the buyer after paying or cancelling. */
export function createStripeProvider(options: {
  secretKey: string;
  successUrl: string;
  cancelUrl: string;
}): PaymentProvider {
  const stripe = new Stripe(options.secretKey);

  return {
    platform: PaymentPlatform.Stripe,

    async createPayment(
      input: CreatePaymentInput,
    ): Promise<CreatePaymentResult> {
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: input.currency.toLowerCase(),
              unit_amount: input.amountCents,
              product_data: { name: input.orderNo },
            },
          },
        ],
        // Metadata echoes back on the webhook so we can resolve the order.
        metadata: { orderId: input.orderId, tenantId: input.tenantId },
        payment_intent_data: {
          metadata: { orderId: input.orderId, tenantId: input.tenantId },
        },
        success_url: options.successUrl,
        cancel_url: options.cancelUrl,
      });
      return {
        platformTxnId: session.id,
        redirectUrl: session.url ?? undefined,
        pending: true,
      };
    },

    // The webhook route hands us an already-verified event.
    parseCallback(payload: Record<string, unknown>): ParsedCallback {
      const event = payload as unknown as VerifiedStripeEvent;
      const obj = event.data.object;
      const metadata = (obj.metadata ?? {}) as Record<string, string>;
      // Checkout session completed → paid. payment_intent.succeeded also paid.
      const success =
        event.type === 'checkout.session.completed' ||
        event.type === 'payment_intent.succeeded';
      const txnId =
        typeof obj.payment_intent === 'string'
          ? obj.payment_intent
          : String(obj.id);
      const amount =
        typeof obj.amount_total === 'number'
          ? obj.amount_total
          : typeof obj.amount === 'number'
            ? obj.amount
            : undefined;
      return {
        platformTxnId: txnId,
        orderId: metadata.orderId ?? '',
        tenantId: metadata.tenantId,
        success,
        amountCents: amount,
      };
    },
  };
}

/**
 * Verifies a raw webhook body + signature and returns the Stripe event.
 * Throws if the signature is invalid (the route maps that to 400).
 */
export function verifyStripeWebhook(
  secretKey: string,
  webhookSecret: string,
  rawBody: string,
  signature: string,
): VerifiedStripeEvent {
  const stripe = new Stripe(secretKey);
  // constructEvent throws on a bad signature — never trust an unverified body.
  return stripe.webhooks.constructEvent(
    rawBody,
    signature,
    webhookSecret,
  ) as unknown as VerifiedStripeEvent;
}
