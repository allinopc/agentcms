/**
 * Allinpay sign/verify round-trip tests.
 *
 * Uses a throwaway RSA key pair (no real merchant credentials) to prove the
 * canonical sign-source ordering and the SHA256withRSA sign → verify path are
 * consistent and reject tampering.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { buildSignSource, signParams, verifySign } from './allinpay-sign.js';

let privateKey: string;
let publicKey: string;

beforeAll(() => {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  // Bare base64 DER (no PEM armor) — the form SYB hands out; toPem() re-wraps.
  privateKey = pair.privateKey
    .export({ type: 'pkcs8', format: 'der' })
    .toString('base64');
  publicKey = pair.publicKey
    .export({ type: 'spki', format: 'der' })
    .toString('base64');
});

describe('buildSignSource', () => {
  it('sorts keys ascending and joins k=v with &', () => {
    const src = buildSignSource({ cusid: 'C', appid: 'A', trxamt: '100' });
    expect(src).toBe('appid=A&cusid=C&trxamt=100');
  });

  it('drops empty, null, undefined values and the sign/signtype keys', () => {
    const src = buildSignSource({
      b: '2',
      a: '1',
      empty: '',
      nil: null,
      undef: undefined,
      sign: 'XXX',
      signtype: 'RSA2',
    });
    expect(src).toBe('a=1&b=2');
  });
});

describe('signParams / verifySign round-trip', () => {
  it('a signature produced by signParams verifies with the public key', () => {
    const params = { cusid: 'C1', appid: 'A1', reqsn: 'R1', trxamt: '100' };
    const sign = signParams(params, privateKey, 'RSA2');
    expect(sign.length).toBeGreaterThan(0);
    expect(verifySign(params, sign, publicKey, 'RSA2')).toBe(true);
  });

  it('rejects a tampered param set', () => {
    const params = { cusid: 'C1', reqsn: 'R1', trxamt: '100' };
    const sign = signParams(params, privateKey);
    // Attacker bumps the amount after signing.
    expect(verifySign({ ...params, trxamt: '999' }, sign, publicKey)).toBe(
      false,
    );
  });

  it('verification ignores the sign/signtype keys in the params', () => {
    const params = { cusid: 'C1', reqsn: 'R1', trxamt: '100' };
    const sign = signParams(params, privateKey);
    // A notify echoes sign + signtype back alongside the data; they must not
    // change the recomputed source.
    expect(
      verifySign({ ...params, sign, signtype: 'RSA2' }, sign, publicKey),
    ).toBe(true);
  });

  it('returns false for an empty or malformed signature instead of throwing', () => {
    const params = { a: '1' };
    expect(verifySign(params, '', publicKey)).toBe(false);
    expect(verifySign(params, 'not-base64-sig!!', publicKey)).toBe(false);
  });
});
