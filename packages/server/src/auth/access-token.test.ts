import { describe, it, expect } from 'vitest';
import { createAccessTokenService } from './access-token.js';

const SECRET = 'test-access-secret';

describe('access token service', () => {
  it('issues a token that verifies and round-trips claims', async () => {
    const svc = createAccessTokenService({ secret: SECRET, ttlSeconds: 900 });
    const token = await svc.issue({
      actorId: 'admin-1',
      actorType: 'admin',
      tenantId: null,
      permissions: ['publish_content'],
    });
    const claims = await svc.verify(token);
    expect(claims.sub).toBe('admin-1');
    expect(claims.actorType).toBe('admin');
    expect(claims.tenantId).toBeNull();
    expect(claims.permissions).toEqual(['publish_content']);
  });

  it('never embeds a password field', async () => {
    const svc = createAccessTokenService({ secret: SECRET, ttlSeconds: 900 });
    const token = await svc.issue({
      actorId: 'admin-1',
      actorType: 'admin',
      tenantId: 't1',
      permissions: [],
    });
    // Decode the payload segment without verifying.
    const payloadJson = JSON.parse(
      Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8'),
    );
    expect(payloadJson).not.toHaveProperty('password');
    expect(payloadJson).not.toHaveProperty('passwordHash');
  });

  it('rejects an expired token', async () => {
    let current = 1_000_000;
    const svc = createAccessTokenService({
      secret: SECRET,
      ttlSeconds: 60,
      now: () => current,
    });
    const token = await svc.issue({
      actorId: 'admin-1',
      actorType: 'admin',
      tenantId: null,
      permissions: [],
    });
    current += 120; // advance past expiry
    await expect(svc.verify(token)).rejects.toBeTruthy();
  });

  it('rejects a token signed with a different secret', async () => {
    const issuer = createAccessTokenService({
      secret: SECRET,
      ttlSeconds: 900,
    });
    const verifier = createAccessTokenService({
      secret: 'other-secret',
      ttlSeconds: 900,
    });
    const token = await issuer.issue({
      actorId: 'admin-1',
      actorType: 'admin',
      tenantId: null,
      permissions: [],
    });
    await expect(verifier.verify(token)).rejects.toBeTruthy();
  });
});
