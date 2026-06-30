/**
 * Alipay provider parseCallback tests.
 *
 * parseCallback normalizes an already-verified Alipay notify form into a
 * ParsedCallback (signature verification is the route's job via the SDK's
 * checkNotifySign). Pure — no network, no real signing.
 */

import { describe, it, expect } from 'vitest';
import { createAlipayProvider } from './alipay-provider.js';

const provider = createAlipayProvider({
  appId: '2021000000000000',
  // A syntactically-plausible dummy key; parseCallback never uses it.
  privateKey: 'dummy',
  alipayPublicKey: 'dummy',
  gateway: 'https://openapi.sandbox.dl.alipaydev.com/gateway.do',
  returnUrl: 'https://x/success',
  notifyUrl: 'https://x/api/payment/webhook/alipay',
});

describe('alipay provider parseCallback', () => {
  it('maps TRADE_SUCCESS to a paid callback and resolves passback params', () => {
    const parsed = provider.parseCallback({
      trade_status: 'TRADE_SUCCESS',
      trade_no: '202401011234567890',
      out_trade_no: 'ORD-20240101-abcd',
      total_amount: '19.99',
      passback_params: encodeURIComponent('tenantId=t1&orderId=o1'),
    });
    expect(parsed.success).toBe(true);
    expect(parsed.tenantId).toBe('t1');
    expect(parsed.orderId).toBe('o1');
    expect(parsed.platformTxnId).toBe('202401011234567890');
    // 19.99 yuan → 1999 cents.
    expect(parsed.amountCents).toBe(1999);
  });

  it('treats a non-success trade status as not paid', () => {
    const parsed = provider.parseCallback({
      trade_status: 'WAIT_BUYER_PAY',
      trade_no: 'tn',
      out_trade_no: 'ORD-x',
      passback_params: encodeURIComponent('tenantId=t2&orderId=o2'),
    });
    expect(parsed.success).toBe(false);
    expect(parsed.tenantId).toBe('t2');
  });

  it('falls back to out_trade_no when passback params are absent', () => {
    const parsed = provider.parseCallback({
      trade_status: 'TRADE_FINISHED',
      trade_no: 'tn2',
      out_trade_no: 'ORD-fallback',
    });
    expect(parsed.success).toBe(true);
    expect(parsed.orderId).toBe('ORD-fallback');
    expect(parsed.tenantId).toBeUndefined();
  });
});
