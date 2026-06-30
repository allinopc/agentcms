/**
 * JWT access-token service.
 *
 * Access tokens are short-lived bearer tokens carrying only identity and
 * authorization context — never the password hash or other secrets. Signed
 * with the configured `jwtSecret` (HS256). Verification rejects expired or
 * tampered tokens.
 *
 * Authorization data (permissions) is embedded so middleware can authorize
 * without a database round-trip on every request; it is refreshed each time a
 * new access token is minted (login / refresh).
 */

import { sign, verify } from 'hono/jwt';
import type { ActorType } from '@agentcms/shared';
import type { SessionRevocation } from './session-revocation.js';

/** Claims carried inside an access token. */
export interface AccessTokenClaims {
  /** Subject: the actor id (admin user id). */
  sub: string;
  /** Actor type for downstream auth context. */
  actorType: ActorType;
  /** Tenant scope; null = platform-level (super admin). */
  tenantId: string | null;
  /** Granted permission action keys. */
  permissions: string[];
  /** Issued-at (seconds since epoch). */
  iat: number;
  /** Expiry (seconds since epoch). */
  exp: number;
}

export interface IssueAccessTokenInput {
  actorId: string;
  actorType: ActorType;
  tenantId: string | null;
  permissions: string[];
}

export interface AccessTokenService {
  issue(input: IssueAccessTokenInput): Promise<string>;
  /** Verifies signature + expiry; throws on invalid/expired tokens. */
  verify(token: string): Promise<AccessTokenClaims>;
}

/**
 * Builds an access-token service bound to a signing secret and TTL.
 *
 * `now` is injectable for deterministic tests.
 */
export function createAccessTokenService(options: {
  secret: string;
  ttlSeconds: number;
  now?: () => number;
  /**
   * Optional revocation store. When set, verify() rejects tokens issued before
   * the user's revocation epoch (instant logout / ban). Omitted in unit tests.
   */
  revocation?: SessionRevocation;
}): AccessTokenService {
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));

  return {
    async issue(input) {
      const iat = now();
      const payload = {
        sub: input.actorId,
        actorType: input.actorType,
        tenantId: input.tenantId,
        permissions: input.permissions,
        iat,
        exp: iat + options.ttlSeconds,
      };
      return sign(payload, options.secret, 'HS256');
    },

    async verify(token) {
      // hono/jwt verify throws on bad signature or expiry.
      const payload = await verify(token, options.secret, 'HS256');
      const claims = payload as unknown as AccessTokenClaims;
      // Instant revocation: a token issued before the user's revocation epoch
      // is rejected even though its signature + expiry are still valid.
      if (
        options.revocation &&
        (await options.revocation.isRevoked(claims.sub, claims.iat))
      ) {
        throw new Error('Token revoked');
      }
      return claims;
    },
  };
}
