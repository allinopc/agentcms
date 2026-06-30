/**
 * Allinpay "Shouyinbao" (SYB) payment provider — H5 cashier.
 *
 * Implements the SYB H5 cashier (`H5UnionPayOrderRequest`, response
 * `AllinpayFrontResp`) against the `PaymentProvider` interface, SDK-free: the
 * vendor ships only a Java SDK, so we build + sign the request ourselves
 * (see `allinpay-sign.ts`) and POST it to the gateway.
 *
 * createPayment: builds the cashier request, signs it (RSA2), POSTs form-encoded
 * to the gateway, and returns `urlJump` (the cashier URL the buyer is sent to).
 * The tenant + order ride in `remark`, which SYB echoes back verbatim on the
 * async notify (which carries no auth context), so parseCallback can resolve
 * them. `reqsn` is the merchant order no (idempotency key).
 *
 * parseCallback: normalizes an already-verified notify form. Signature
 * verification is the route's job (`verifyAllinpayNotify`), kept separate so the
 * crypto stays out of the provider abstraction — mirrors the Alipay provider.
 *
 * Credentials (cusid/appid/keys) come from per-tenant settings, never env, and
 * are never logged (skill credential boundary).
 */

import { PaymentPlatform } from '@agentcms/shared';
import type {
  PaymentProvider,
  ParsedCallback,
  CreatePaymentInput,
  CreatePaymentResult,
} from './payment-provider.js';
import {
  signParams,
  verifySign,
  type AllinpaySignType,
} from './allinpay-sign.js';

export interface AllinpayConfig {
  /** Merchant number (cusid). */
  cusId: string;
  /** Application id (appid). */
  appId: string;
  /** Merchant private key (PKCS#8, bare base64 or PEM) for signing. */
  privateKey: string;
  /** Platform public key for verifying async notifies. */
  publicKey: string;
  /** Signature type configured on the merchant (RSA / RSA2). */
  signType: AllinpaySignType;
  /** SYB gateway base URL for the H5 cashier order endpoint. */
  gatewayUrl: string;
  /** Async server-to-server notify endpoint (the webhook). */
  notifyUrl: string;
  /** Sync return URL the buyer lands on after paying (https, no query). */
  returnUrl: string;
}

/** SYB success return code (AllinpayResp.retcode). */
const RETCODE_SUCCESS = 'SUCCESS';

/** Generates a SYB-style random string for the `randomstr` field. */
function randomStr(): string {
  // 16 hex chars; SYB only requires a non-empty random token per request.
  let s = '';
  for (let i = 0; i < 16; i += 1) {
    s += Math.floor(Math.random() * 16).toString(16);
  }
  return s;
}

/** Encodes a flat string map as application/x-www-form-urlencoded. */
function formEncode(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

/**
 * Builds the signed H5 cashier request body. Pulled out (and exported) so it can
 * be unit-tested without performing a network call.
 */
export function buildCashierRequest(
  cfg: AllinpayConfig,
  input: CreatePaymentInput,
  random: string = randomStr(),
): Record<string, string> {
  const params: Record<string, string> = {
    cusid: cfg.cusId,
    appid: cfg.appId,
    version: '11',
    trxamt: String(input.amountCents), // SYB amount is in cents (分)
    reqsn: input.orderNo, // merchant order no — idempotency key
    charset: 'UTF-8',
    randomstr: random,
    body: input.orderNo,
    returl: cfg.returnUrl,
    notify_url: cfg.notifyUrl,
    signtype: cfg.signType,
    // Echoed back verbatim on the async notify so we resolve tenant + order.
    remark: `tenantId=${input.tenantId}&orderId=${input.orderId}`,
  };
  params.sign = signParams(params, cfg.privateKey, cfg.signType);
  return params;
}

export function createAllinpayProvider(cfg: AllinpayConfig): PaymentProvider {
  return {
    platform: PaymentPlatform.Allinpay,

    async createPayment(
      input: CreatePaymentInput,
    ): Promise<CreatePaymentResult> {
      const params = buildCashierRequest(cfg, input);
      const res = await fetch(cfg.gatewayUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: formEncode(params),
      });
      if (!res.ok) {
        throw new Error(`Allinpay gateway HTTP ${res.status}`);
      }
      const data = (await res.json()) as Record<string, unknown>;
      if (String(data.retcode) !== RETCODE_SUCCESS) {
        // retmsg is safe to surface (no secrets); keys are never logged.
        throw new Error(
          `Allinpay order failed: ${String(data.retmsg ?? data.retcode ?? 'unknown')}`,
        );
      }
      const url = data.urlJump ?? data.urljump;
      if (typeof url !== 'string' || url === '') {
        throw new Error('Allinpay order returned no cashier URL');
      }
      return {
        redirectUrl: url,
        platformTxnId:
          typeof data.trxid === 'string' ? data.trxid : undefined,
        pending: true,
      };
    },

    parseCallback(payload: Record<string, unknown>): ParsedCallback {
      // SYB notify: trxstatus "0000" = success; trxid is the platform txn.
      const trxStatus = String(payload.trxstatus ?? '');
      const success = trxStatus === '0000';
      const txnId = String(payload.trxid ?? '');
      const amount =
        payload.trxamt !== undefined && payload.trxamt !== null
          ? Number.parseInt(String(payload.trxamt), 10)
          : undefined;

      // tenantId + orderId come back via `remark` (URL-encoded pairs we set).
      let tenantId: string | undefined;
      let orderId = String(payload.reqsn ?? '');
      const remark = payload.remark;
      if (typeof remark === 'string') {
        const pairs = new URLSearchParams(remark);
        tenantId = pairs.get('tenantId') ?? undefined;
        orderId = pairs.get('orderId') ?? orderId;
      }

      return {
        platformTxnId: txnId,
        orderId,
        tenantId,
        success,
        amountCents: Number.isFinite(amount) ? amount : undefined,
      };
    },
  };
}

/**
 * Verifies a SYB async-notify form (RSA/RSA2) using the platform public key.
 * Returns false on an invalid/missing signature so the route can reject it.
 * Never trust an unverified notify.
 */
export function verifyAllinpayNotify(
  cfg: AllinpayConfig,
  postData: Record<string, string>,
): boolean {
  const sign = postData.sign;
  if (typeof sign !== 'string') return false;
  return verifySign(postData, sign, cfg.publicKey, cfg.signType);
}
