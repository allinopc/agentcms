/**
 * Alipay payment provider (sandbox + production).
 *
 * `createPayment` builds a page-pay redirect URL via the official SDK
 * (`alipay.trade.page.pay`). The tenant id rides in `passback_params` so the
 * async notify (which carries no auth context) can resolve it back; the order
 * id is the merchant `out_trade_no`.
 *
 * `parseCallback` normalizes an already-verified notify form into a
 * ParsedCallback — signature verification is the route's job
 * (`verifyAlipayNotify` uses the SDK's `checkNotifySign`, RSA2). Kept in its
 * own module so the SDK import stays out of the SDK-free provider abstraction.
 */

import { AlipaySdk } from 'alipay-sdk';
import { PaymentPlatform } from '@agentcms/shared';
import type {
  PaymentProvider,
  ParsedCallback,
  CreatePaymentInput,
  CreatePaymentResult,
} from './payment-provider.js';

export interface AlipayConfig {
  appId: string;
  privateKey: string;
  alipayPublicKey: string;
  gateway: string;
  /** Where Alipay redirects the buyer after paying (sync return). */
  returnUrl: string;
  /** Async server-to-server notify endpoint (the webhook). */
  notifyUrl: string;
}

function buildSdk(cfg: AlipayConfig): AlipaySdk {
  return new AlipaySdk({
    appId: cfg.appId,
    privateKey: cfg.privateKey,
    alipayPublicKey: cfg.alipayPublicKey,
    gateway: cfg.gateway,
    signType: 'RSA2',
  });
}

export function createAlipayProvider(cfg: AlipayConfig): PaymentProvider {
  const sdk = buildSdk(cfg);

  return {
    platform: PaymentPlatform.Alipay,

    async createPayment(
      input: CreatePaymentInput,
    ): Promise<CreatePaymentResult> {
      // Amount is in yuan with 2 decimals; our orders store integer cents.
      const totalAmount = (input.amountCents / 100).toFixed(2);
      const url = sdk.pageExecute('alipay.trade.page.pay', 'GET', {
        notifyUrl: cfg.notifyUrl,
        returnUrl: cfg.returnUrl,
        bizContent: {
          out_trade_no: input.orderNo,
          total_amount: totalAmount,
          subject: input.orderNo,
          product_code: 'FAST_INSTANT_TRADE_PAY',
          // Echoed back on the async notify so we can resolve the tenant/order.
          passback_params: encodeURIComponent(
            `tenantId=${input.tenantId}&orderId=${input.orderId}`,
          ),
        },
      });
      return { redirectUrl: url, pending: true };
    },

    parseCallback(payload: Record<string, unknown>): ParsedCallback {
      const tradeStatus = String(payload.trade_status ?? '');
      const success =
        tradeStatus === 'TRADE_SUCCESS' || tradeStatus === 'TRADE_FINISHED';
      const txnId = String(payload.trade_no ?? '');
      const amount =
        typeof payload.total_amount === 'string'
          ? Math.round(parseFloat(payload.total_amount) * 100)
          : undefined;

      // tenantId + orderId come back via passback_params (URL-encoded pairs).
      let tenantId: string | undefined;
      let orderId = String(payload.out_trade_no ?? '');
      const passback = payload.passback_params;
      if (typeof passback === 'string') {
        const params = new URLSearchParams(decodeURIComponent(passback));
        tenantId = params.get('tenantId') ?? undefined;
        orderId = params.get('orderId') ?? orderId;
      }

      return {
        platformTxnId: txnId,
        orderId,
        tenantId,
        success,
        amountCents: amount,
      };
    },
  };
}

/**
 * Verifies an Alipay async-notify form (RSA2) and returns whether it is
 * authentic. Returns false on an invalid signature so the route can reject it.
 * Never trust an unverified notify.
 */
export function verifyAlipayNotify(
  cfg: AlipayConfig,
  postData: Record<string, string>,
): boolean {
  try {
    return buildSdk(cfg).checkNotifySign(postData);
  } catch {
    return false;
  }
}
