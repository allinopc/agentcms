/**
 * Session revocation tests (in-memory + Redis-shaped fake).
 *
 * A token is revoked iff it was issued strictly before the user's revocation
 * epoch. Tokens issued at/after the stamp survive (a fresh login after logout).
 */

import { describe, it, expect } from 'vitest';
import {
  createInMemoryRevocation,
  createRedisRevocation,
  type RevocationRedis,
} from './session-revocation.js';

describe('createInMemoryRevocation', () => {
  it('revokes tokens issued before the stamp, keeps later ones', async () => {
    const t = 1000;
    const rev = createInMemoryRevocation({ ttlSeconds: 900, now: () => t });
    expect(await rev.isRevoked('u1', 999)).toBe(false); // no stamp yet
    await rev.revokeUser('u1');
    expect(await rev.isRevoked('u1', 999)).toBe(true); // older token
    expect(await rev.isRevoked('u1', 1000)).toBe(false); // re-login at stamp
    expect(await rev.isRevoked('u2', 1)).toBe(false); // other user untouched
  });

  it('expires the stamp after ttl', async () => {
    let t = 100;
    const rev = createInMemoryRevocation({ ttlSeconds: 10, now: () => t });
    await rev.revokeUser('u1');
    t = 111; // past ttl
    expect(await rev.isRevoked('u1', 50)).toBe(false);
  });
});

describe('createRedisRevocation', () => {
  it('sets with EX ttl and reads the epoch back', async () => {
    const store = new Map<string, string>();
    const fake: RevocationRedis = {
      async set(key, value) {
        store.set(key, value);
        return 'OK';
      },
      async get(key) {
        return store.get(key) ?? null;
      },
    };
    const rev = createRedisRevocation(fake, { ttlSeconds: 900, now: () => 500 });
    expect(await rev.isRevoked('u1', 499)).toBe(false);
    await rev.revokeUser('u1');
    expect(await rev.isRevoked('u1', 499)).toBe(true);
    expect(await rev.isRevoked('u1', 500)).toBe(false);
  });
});
