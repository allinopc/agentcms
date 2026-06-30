/**
 * Payment webhook routes (Stripe).
 *
 * Mounted at `/api/payment/webhook`. Unauthenticated by design — the webhook is
 * authenticated by Stripe's signature over the raw body, NOT by an API key.
 * The route reads the raw body, verifies the signature with the SDK, then hands
 * the verified event to the payment service, which is idempotent (a replayed
 * event collides on the (platform, txn) unique index and is a no-op).
 *
 * Returns 200 on success/duplicate so Stripe stops retrying; 400 on a bad
 * signature; 503 if Stripe is not configured.
 */

import { Hono } from 'hono';
import { PaymentPlatform } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import {
  createStripeProvider,
  verifyStripeWebhook,
  type VerifiedStripeEvent,
} from '../../payment/stripe-provider.js';
import {
  createAlipayProvider,
  verifyAlipayNotify,
} from '../../payment/alipay-provider.js';
import {
  createAllinpayProvider,
  verifyAllinpayNotify,
} from '../../payment/allinpay-provider.js';

export function createPaymentWebhookRoutes(
  services: Services,
): Hono<AppBindings> {
  const router = new Hono<AppBindings>();

  router.post('/stripe', async (c) => {
    const signature = c.req.header('stripe-signature');
    if (!signature) {
      return c.json({ error: 'missing_signature' }, 400);
    }

    // Raw body is required for signature verification — read it as text.
    const rawBody = await c.req.text();

    // Stripe credentials are per-tenant. The webhook secret needed to VERIFY the
    // body lives in the tenant's config, but the tenantId lives in the body's
    // metadata — a chicken-and-egg. Resolve it by parsing the raw body as JSON
    // WITHOUT trusting it, solely to read metadata.tenantId; the real trust
    // boundary is verifyStripeWebhook below, which rejects a forged body.
    let tenantId: string | undefined;
    try {
      const unverified = JSON.parse(rawBody) as {
        data?: { object?: { metadata?: Record<string, string> } };
      };
      tenantId = unverified.data?.object?.metadata?.tenantId;
    } catch {
      return c.json({ error: 'invalid_body' }, 400);
    }
    if (!tenantId) {
      // No tenant context → can't verify; ack so Stripe stops (nothing to do).
      return c.json({ received: true });
    }

    const cfg = await services.stripeConfig.getProviderConfig(tenantId);
    if (!cfg) {
      // Tenant has no enabled Stripe config — not actionable.
      return c.json({ received: true });
    }

    let event: VerifiedStripeEvent;
    try {
      event = verifyStripeWebhook(
        cfg.secretKey,
        cfg.webhookSecret,
        rawBody,
        signature,
      );
    } catch {
      // Bad signature → reject; never process an unverified body.
      return c.json({ error: 'invalid_signature' }, 400);
    }

    const provider = createStripeProvider({
      secretKey: cfg.secretKey,
      successUrl: '',
      cancelUrl: '',
    });
    const parsed = provider.parseCallback(
      event as unknown as Record<string, unknown>,
    );
    if (!parsed || !parsed.tenantId || !parsed.orderId) {
      // Event we don't act on (or missing metadata) — ack so Stripe stops.
      return c.json({ received: true });
    }

    const result = await services.payments.handleCallback({
      tenantId: parsed.tenantId,
      platform: PaymentPlatform.Stripe,
      parsed,
      payload: event as unknown as Record<string, unknown>,
    });
    return c.json({ received: true, ...result });
  });

  router.post('/alipay', async (c) => {
    // Alipay sends an application/x-www-form-urlencoded notify.
    const form = await c.req.parseBody();
    const postData = form as Record<string, string>;

    // Credentials are per-tenant. tenantId rides in passback_params (URL-encoded
    // pairs we set in createPayment); extract it FIRST (no secret needed) to load
    // that tenant's config, then verify the signature with its keys.
    let tenantId: string | undefined;
    const passback = postData.passback_params;
    if (typeof passback === 'string' && passback) {
      const params = new URLSearchParams(decodeURIComponent(passback));
      tenantId = params.get('tenantId') ?? undefined;
    }
    if (!tenantId) {
      // No tenant context → can't verify; ack so Alipay stops (nothing to do).
      return c.text('success');
    }

    const cfg = await services.alipayConfig.getProviderConfig(tenantId);
    if (!cfg) {
      // Tenant has no enabled Alipay config — not actionable.
      return c.text('success');
    }

    if (!verifyAlipayNotify(
      {
        appId: cfg.appId,
        privateKey: cfg.privateKey,
        alipayPublicKey: cfg.publicKey,
        gateway: cfg.gatewayUrl,
        returnUrl: '',
        notifyUrl: '',
      },
      postData,
    )) {
      // Bad signature → reject; Alipay expects literal "failure" to retry.
      return c.text('failure', 400);
    }

    const provider = createAlipayProvider({
      appId: cfg.appId,
      privateKey: cfg.privateKey,
      alipayPublicKey: cfg.publicKey,
      gateway: cfg.gatewayUrl,
      returnUrl: '',
      notifyUrl: '',
    });
    const parsed = provider.parseCallback(postData);
    if (!parsed || !parsed.tenantId || !parsed.orderId) {
      // Verified but not actionable — ack so Alipay stops retrying.
      return c.text('success');
    }

    await services.payments.handleCallback({
      tenantId: parsed.tenantId,
      platform: PaymentPlatform.Alipay,
      parsed,
      payload: { ...postData },
    });
    // Alipay requires the literal body "success" to stop retrying.
    return c.text('success');
  });

  router.post('/allinpay', async (c) => {
    // Allinpay (SYB) credentials are per-tenant. The notify echoes our `remark`
    // back, which carries tenantId+orderId — extract it FIRST (no secret needed)
    // to load that tenant's config, then verify the signature with its key.
    const form = await c.req.parseBody();
    const postData = form as Record<string, string>;

    // Resolve tenant from remark without trusting the payload yet.
    const remark = typeof postData.remark === 'string' ? postData.remark : '';
    const tenantId = new URLSearchParams(remark).get('tenantId') ?? undefined;
    if (!tenantId) {
      // No tenant context → can't verify; ack so SYB stops (nothing to do).
      return c.text('success');
    }

    const cfg = await services.allinpayConfig.getProviderConfig(tenantId);
    if (!cfg) {
      // Tenant has no enabled Allinpay config — not actionable.
      return c.text('success');
    }

    const provider = createAllinpayProvider({
      cusId: cfg.cusId,
      appId: cfg.appId,
      privateKey: cfg.privateKey,
      publicKey: cfg.publicKey,
      signType: cfg.signType,
      gatewayUrl: cfg.gatewayUrl,
      returnUrl: '',
      notifyUrl: '',
    });

    if (
      !verifyAllinpayNotify(
        {
          cusId: cfg.cusId,
          appId: cfg.appId,
          privateKey: cfg.privateKey,
          publicKey: cfg.publicKey,
          signType: cfg.signType,
          gatewayUrl: cfg.gatewayUrl,
          returnUrl: '',
          notifyUrl: '',
        },
        postData,
      )
    ) {
      // Bad signature → reject; SYB retries on a non-success body.
      return c.text('failure', 400);
    }

    const parsed = provider.parseCallback(postData);
    if (!parsed.orderId) {
      return c.text('success');
    }

    await services.payments.handleCallback({
      tenantId,
      platform: PaymentPlatform.Allinpay,
      parsed,
      // Spread into a plain object: parseBody() returns a null-prototype object
      // that drizzle's insert mapper rejects when written to the jsonb column.
      payload: { ...postData },
    });
    // SYB requires the literal body "success" to stop retrying.
    return c.text('success');
  });

  return router;
}
