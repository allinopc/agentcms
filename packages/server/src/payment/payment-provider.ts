/**
 * Payment provider abstraction (Phase 4, design document section 5).
 *
 * Payment channels are hidden behind a small `PaymentProvider` interface so the
 * payment service depends on an interface, not a concrete SDK. v1 ships the
 * manual-confirmation provider as the only real implementation: it creates a
 * pending intent that an admin later confirms by hand (no webhook). WeChat Pay,
 * Alipay, and Stripe are registered as stubs that throw until their real SDKs
 * are integrated in later sub-phases — never silently succeeding.
 */

import { PaymentPlatform } from '@agentcms/shared';

/** Inputs needed to start a payment against a provider. */
export interface CreatePaymentInput {
  orderId: string;
  orderNo: string;
  amountCents: number;
  currency: string;
  /** Tenant the order belongs to; embedded in provider metadata so an inbound
   *  webhook (which carries no tenant context) can resolve it back. */
  tenantId: string;
}

/** What a provider returns when a payment is initiated. */
export interface CreatePaymentResult {
  /** Provider transaction id when known immediately (manual: undefined). */
  platformTxnId?: string;
  /** Redirect / QR URL the client uses to pay (real providers). */
  redirectUrl?: string;
  /** Whether the intent is awaiting confirmation (always true in v1). */
  pending: boolean;
}

/** Normalized result of parsing an inbound provider callback. */
export interface ParsedCallback {
  platformTxnId: string;
  /** Order the callback resolves to (provider echoes it back). */
  orderId: string;
  /** Tenant resolved from provider metadata (webhook carries no auth context). */
  tenantId?: string;
  success: boolean;
  amountCents?: number;
}

export interface PaymentProvider {
  readonly platform: string;
  /** Starts a payment; returns provider txn/redirect info. */
  createPayment(input: CreatePaymentInput): Promise<CreatePaymentResult>;
  /** Parses + validates a raw inbound callback into a normalized result. */
  parseCallback(payload: Record<string, unknown>): ParsedCallback;
}

/** Thrown when a not-yet-integrated provider channel is invoked. */
export class ProviderNotImplementedError extends Error {
  constructor(platform: string) {
    super(`Payment provider "${platform}" is not implemented yet`);
    this.name = 'ProviderNotImplementedError';
  }
}

/**
 * Manual-confirmation provider (v1 real implementation). Creating a payment just
 * registers a pending intent; an admin marks it paid by hand. There is no
 * webhook, so parseCallback is unsupported.
 */
export function createManualProvider(): PaymentProvider {
  return {
    platform: PaymentPlatform.Manual,
    async createPayment() {
      return { pending: true };
    },
    parseCallback() {
      throw new ProviderNotImplementedError(PaymentPlatform.Manual);
    },
  };
}

/** Registry of all known providers keyed by platform. */
export type ProviderRegistry = Record<string, PaymentProvider>;

/**
 * Builds the default registry. v1 ships only the manual provider; other
 * platforms are unregistered, so `providerFor` rejects them with a clear
 * error. Register a real provider here when its SDK is integrated.
 */
export function createProviderRegistry(
  overrides: Partial<ProviderRegistry> = {},
): ProviderRegistry {
  return {
    [PaymentPlatform.Manual]: createManualProvider(),
    ...overrides,
  };
}
