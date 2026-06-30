/**
 * Fixed-window rate limiter (in-memory).
 *
 * Caps requests per client over a fixed window, keyed by client IP (derived
 * from a trusted reverse-proxy hop in X-Forwarded-For — see `clientKey`).
 * Intended for the abuse-prone unauthenticated endpoints (login, register,
 * password reset, payment initiation) so a single client cannot brute-force or
 * flood them. On limit breach it returns 429 with a Retry-After header.
 *
 * ponytail: in-memory store — counters live in this process and reset on
 * restart, and are NOT shared across instances. Single-instance deploys are
 * fine; for horizontal scaling, back this with Redis (INCR + EXPIRE) keyed the
 * same way. The window map is swept lazily so it cannot grow unbounded.
 */

import type { MiddlewareHandler, Context } from 'hono';
import { apiError, ApiErrorCode } from '@agentcms/shared';
import type { AppBindings } from '../http/context.js';

export interface RateLimitOptions {
  /** Max requests allowed per window per client. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
  /**
   * Number of trusted reverse-proxy hops in front of this server (e.g. 1 for a
   * single Caddy/nginx). The client IP is read as the Nth-from-rightmost entry
   * of X-Forwarded-For, since the rightmost entries are appended by our own
   * trusted proxies and cannot be spoofed, whereas the leftmost entry is fully
   * client-controlled. Defaults to 1.
   */
  trustedProxyHops?: number;
  /** Injectable clock for deterministic tests. */
  now?: () => number;
}

interface Counter {
  count: number;
  resetAt: number;
}

export function rateLimit(
  options: RateLimitOptions,
): MiddlewareHandler<AppBindings> {
  const { limit, windowMs } = options;
  const now = options.now ?? (() => Date.now());
  const trustedHops = Math.max(1, options.trustedProxyHops ?? 1);
  const buckets = new Map<string, Counter>();

  function clientKey(c: Context): string {
    // Derive the client IP from a TRUSTED hop, not the spoofable leftmost
    // X-Forwarded-For value. With `trustedHops` proxies appending to XFF, the
    // real client is the entry `trustedHops` from the right; everything to its
    // left is client-supplied and must not be trusted for keying.
    const fwd = c.req.header('x-forwarded-for');
    if (fwd) {
      const parts = fwd
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      const idx = parts.length - trustedHops;
      if (idx >= 0 && parts[idx]) return parts[idx]!;
      // Fewer entries than trusted hops → request did not traverse the expected
      // proxy chain; fall back to the leftmost rather than failing open.
      if (parts[0]) return parts[0];
    }
    return c.req.header('x-real-ip') ?? 'unknown';
  }

  return async (c, next) => {
    const t = now();
    const key = clientKey(c);
    const bucket = buckets.get(key);

    if (!bucket || t >= bucket.resetAt) {
      // Sweep expired entries opportunistically to bound memory.
      if (buckets.size > 10_000) {
        for (const [k, v] of buckets) if (t >= v.resetAt) buckets.delete(k);
      }
      buckets.set(key, { count: 1, resetAt: t + windowMs });
      return next();
    }

    if (bucket.count >= limit) {
      const retryAfter = Math.ceil((bucket.resetAt - t) / 1000);
      c.header('Retry-After', String(retryAfter));
      return c.json(
        apiError(ApiErrorCode.RateLimited, 'Too many requests', {
          requestId: c.get('requestId'),
        }),
        429,
      );
    }

    bucket.count += 1;
    return next();
  };
}
