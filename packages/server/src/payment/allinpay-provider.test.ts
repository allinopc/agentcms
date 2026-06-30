/**
 * Allinpay provider tests — request building + callback parsing (no network).
 */

import { describe, it, expect } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import {
  buildCashierRequest,
  createAllinpayProvider,
  verifyAllinpayNotify,
  type AllinpayConfig,
} from './allinpay-provider.js';
import { signParams, verifySign } from './allinpay-sign.js';

function makeConfig(): AllinpayConfig {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    cusId: 'CUS123',
    appId: 'APP123',
    privateKey: pair.privateKey
      .export({ type: 'pkcs8', format: 'der' })
      .toString('base64'),
    publicKey: pair.publicKey
      .export({ type: 'spki', format: 'der' })
      .toString('base64'),
    signType: 'RSA2',
    gatewayUrl: 'https://syb.example.com/apiweb/unitorder/pay',
    notifyUrl: 'https://cms.example.com/api/payment/webhook/allinpay',
    returnUrl: 'https://cms.example.com/payment/success',
  };
}

const input = {
  orderId: 'order-uuid-1',
  orderNo: 'NO20260622001',
  amountCents: 1990,
  currency: 'CNY',
  tenantId: 'tenant-uuid-1',
};

describe('buildCashierRequest', () => {
  it('fills the required H5 cashier fields with amount in cents', () => {
    const cfg = makeConfig();
    const req = buildCashierRequest(cfg, input, 'fixedrandom123456');
    expect(req.cusid).toBe('CUS123');
    expect(req.appid).toBe('APP123');
    expect(req.trxamt).toBe('1990'); // cents, not yuan
    expect(req.reqsn).toBe('NO20260622001');
    expect(req.charset).toBe('UTF-8');
    expect(req.returl).toBe(cfg.returnUrl);
    expect(req.notify_url).toBe(cfg.notifyUrl);
    expect(req.signtype).toBe('RSA2');
    expect(req.remark).toBe('tenantId=tenant-uuid-1&orderId=order-uuid-1');
    expect(req.sign.length).toBeGreaterThan(0);
  });

  it('produces a signature that verifies with the platform public key', () => {
    const cfg = makeConfig();
    const req = buildCashierRequest(cfg, input, 'fixedrandom123456');
    const { sign, ...signed } = req;
    expect(verifySign(signed, sign, cfg.publicKey, 'RSA2')).toBe(true);
  });
});

describe('parseCallback', () => {
  it('resolves tenant + order from remark and maps trxstatus 0000 to success', () => {
    const provider = createAllinpayProvider(makeConfig());
    const parsed = provider.parseCallback({
      trxstatus: '0000',
      trxid: 'PLATFORM-TXN-1',
      trxamt: '1990',
      reqsn: 'NO20260622001',
      remark: 'tenantId=tenant-uuid-1&orderId=order-uuid-1',
    });
    expect(parsed.success).toBe(true);
    expect(parsed.platformTxnId).toBe('PLATFORM-TXN-1');
    expect(parsed.tenantId).toBe('tenant-uuid-1');
    expect(parsed.orderId).toBe('order-uuid-1');
    expect(parsed.amountCents).toBe(1990);
  });

  it('treats a non-0000 trxstatus as failure', () => {
    const provider = createAllinpayProvider(makeConfig());
    const parsed = provider.parseCallback({
      trxstatus: '2000',
      trxid: 'X',
      reqsn: 'NO1',
    });
    expect(parsed.success).toBe(false);
  });
});

describe('verifyAllinpayNotify', () => {
  it('accepts a notify signed with the merchant key and rejects tampering', () => {
    const cfg = makeConfig();
    // Build a notify payload and sign it as the platform would (same key pair
    // in the test acts as both signer and verifier).
    const notify: Record<string, string> = {
      trxstatus: '0000',
      trxid: 'T1',
      reqsn: 'NO1',
      remark: 'tenantId=t&orderId=o',
    };
    notify.sign = signParams(notify, cfg.privateKey, 'RSA2');
    expect(verifyAllinpayNotify(cfg, notify)).toBe(true);

    const tampered = { ...notify, trxamt: '999999' };
    expect(verifyAllinpayNotify(cfg, tampered)).toBe(false);
  });

  it('rejects a notify with no signature', () => {
    const cfg = makeConfig();
    expect(verifyAllinpayNotify(cfg, { trxstatus: '0000' })).toBe(false);
  });
});
