/**
 * Rate limiter tests.
 *
 * Drives the middleware on a tiny Hono app with an injected clock so window
 * behavior is deterministic: requests under the limit pass, the next is 429
 * with Retry-After, and a new window resets the count. Distinct client IPs are
 * counted independently.
 */

import { describe, it, expect } from 'vitest';
import { Hono } from 'hono';
import { rateLimit } from './rate-limit.js';

/** Builds an app whose only route is rate-limited by the given options. */
function appWith(limit: number, windowMs: number, clock: { t: number }) {
  const app = new Hono();
  app.use('*', rateLimit({ limit, windowMs, now: () => clock.t }));
  app.get('/', (c) => c.text('ok'));
  return app;
}

const ipA = { 'x-forwarded-for': '1.1.1.1' };
const ipB = { 'x-forwarded-for': '2.2.2.2' };

describe('rateLimit', () => {
  it('allows requests up to the limit then 429s', async () => {
    const clock = { t: 0 };
    const app = appWith(3, 60_000, clock);

    for (let i = 0; i < 3; i++) {
      const res = await app.request('/', { headers: ipA });
      expect(res.status).toBe(200);
    }
    const blocked = await app.request('/', { headers: ipA });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBeTruthy();
  });

  it('resets after the window elapses', async () => {
    const clock = { t: 0 };
    const app = appWith(1, 60_000, clock);

    expect((await app.request('/', { headers: ipA })).status).toBe(200);
    expect((await app.request('/', { headers: ipA })).status).toBe(429);

    clock.t = 60_000; // window elapsed
    expect((await app.request('/', { headers: ipA })).status).toBe(200);
  });

  it('counts distinct clients independently', async () => {
    const clock = { t: 0 };
    const app = appWith(1, 60_000, clock);

    expect((await app.request('/', { headers: ipA })).status).toBe(200);
    // A different IP has its own bucket.
    expect((await app.request('/', { headers: ipB })).status).toBe(200);
    // The first IP is now over its limit.
    expect((await app.request('/', { headers: ipA })).status).toBe(429);
  });

  it('keys on the trusted-hop IP, so spoofing the leftmost XFF value cannot evade the limit', async () => {
    const clock = { t: 0 };
    // One trusted proxy (Caddy) appends the real client IP as the rightmost
    // entry. The client controls everything to its left.
    const app = new Hono();
    app.use(
      '*',
      rateLimit({ limit: 1, windowMs: 60_000, trustedProxyHops: 1, now: () => clock.t }),
    );
    app.get('/', (c) => c.text('ok'));

    // Same real client (9.9.9.9 = rightmost) rotates the spoofed leftmost IP.
    const first = await app.request('/', {
      headers: { 'x-forwarded-for': 'aaa, 9.9.9.9' },
    });
    expect(first.status).toBe(200);
    const second = await app.request('/', {
      headers: { 'x-forwarded-for': 'bbb, 9.9.9.9' },
    });
    // Despite the different spoofed leftmost value, the bucket is the same.
    expect(second.status).toBe(429);
  });
});
