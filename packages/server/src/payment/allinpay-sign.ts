/**
 * Allinpay "Shouyinbao" (SYB) signing + verification — protocol layer, SDK-free.
 *
 * Re-implements the SYB signature scheme in TypeScript from the protocol spec
 * (the vendor ships only a Java SDK). Kept in its own module so the crypto stays
 * out of the provider abstraction and can be unit-tested with a throwaway key
 * pair (sign → verify round-trip), independent of any real merchant credentials.
 *
 * Scheme (RSA / "RSA2"):
 *   1. Take all request params that are non-empty and not `sign`/`signtype`.
 *   2. Sort keys ascending (ASCII), join as `k1=v1&k2=v2&...` (no trailing &).
 *   3. Sign that string with the merchant private key using SHA256withRSA.
 *   4. base64-encode the signature → the `sign` field.
 * Verification of an async notify reverses step 4 with the platform public key.
 *
 * Credential boundary (per skill governance): private/public keys are passed in
 * by the caller from a secret store; this module never logs them.
 */

import { createSign, createVerify, createPrivateKey, createPublicKey } from 'node:crypto';

/** Signature algorithms SYB supports. We implement the RSA family (RSA/RSA2). */
export type AllinpaySignType = 'RSA' | 'RSA2';

/** Keys that never participate in the signed string. */
const SIGN_EXCLUDED = new Set(['sign', 'signtype']);

/**
 * Builds the canonical sign source string: non-empty params (excluding sign /
 * signtype) sorted by key ascending, joined `k=v&...`. Values are used verbatim
 * (SYB does not URL-encode the signed string).
 */
export function buildSignSource(params: Record<string, unknown>): string {
  return Object.keys(params)
    .filter((k) => !SIGN_EXCLUDED.has(k))
    .filter((k) => {
      const v = params[k];
      return v !== undefined && v !== null && String(v) !== '';
    })
    .sort()
    .map((k) => `${k}=${String(params[k])}`)
    .join('&');
}

/**
 * Wraps a bare base64 DER key body (the form SYB hands out — no PEM armor) in
 * PEM so Node's crypto can parse it. If the input already looks like PEM it is
 * returned unchanged.
 */
function toPem(key: string, kind: 'PRIVATE' | 'PUBLIC'): string {
  const trimmed = key.trim();
  if (trimmed.includes('-----BEGIN')) return trimmed;
  const label = kind === 'PRIVATE' ? 'PRIVATE KEY' : 'PUBLIC KEY';
  const body = trimmed.replace(/\s+/g, '').match(/.{1,64}/g)?.join('\n') ?? '';
  return `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----\n`;
}

/**
 * Node sign/verify algorithm per SYB sign type. SYB's "RSA" and "RSA2" both
 * sign with SHA256withRSA in practice — the distinction is platform config,
 * not the digest — so both map to the same algorithm today. Kept as a map so a
 * future divergence is a one-line change rather than a control-flow rewrite.
 */
const SIGN_ALGORITHMS: Record<AllinpaySignType, string> = {
  RSA: 'RSA-SHA256',
  RSA2: 'RSA-SHA256',
};

/**
 * Signs the request params and returns the base64 signature for the `sign`
 * field. `privateKey` is the merchant PKCS#8 key (bare base64 or PEM).
 */
export function signParams(
  params: Record<string, unknown>,
  privateKey: string,
  signType: AllinpaySignType = 'RSA2',
): string {
  const source = buildSignSource(params);
  const signer = createSign(SIGN_ALGORITHMS[signType]);
  signer.update(source, 'utf8');
  signer.end();
  const key = createPrivateKey(toPem(privateKey, 'PRIVATE'));
  return signer.sign(key, 'base64');
}

/**
 * Verifies an inbound notify: rebuilds the sign source from the notify params
 * (excluding sign/signtype) and checks the base64 `sign` against the platform
 * public key. Returns false on any malformed key/signature — never throws — so
 * a bad notify is rejected, not crashed on.
 */
export function verifySign(
  params: Record<string, unknown>,
  signatureBase64: string,
  publicKey: string,
  signType: AllinpaySignType = 'RSA2',
): boolean {
  if (!signatureBase64) return false;
  try {
    const source = buildSignSource(params);
    const verifier = createVerify(SIGN_ALGORITHMS[signType]);
    verifier.update(source, 'utf8');
    verifier.end();
    const key = createPublicKey(toPem(publicKey, 'PUBLIC'));
    return verifier.verify(key, signatureBase64, 'base64');
  } catch {
    return false;
  }
}
