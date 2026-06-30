/**
 * Admin auth API tests.
 *
 * Mocks fetch to confirm: login posts credentials and unwraps tokens; a server
 * error preserves the stable error code via ApiClientError; and authed calls
 * (/me, logout) send the Authorization bearer header.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { loginRequest, fetchProfile, logoutRequest } from './auth.js';
import { ApiClientError } from './client.js';

function jsonResponse(status: number, payload: unknown): Response {
  return {
    status,
    json: async () => payload,
  } as unknown as Response;
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loginRequest', () => {
  it('posts credentials and returns tokens', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        ok: true,
        data: {
          accessToken: 'at',
          refreshToken: 'rt',
          expiresAt: '2026-01-01T00:00:00.000Z',
        },
      }),
    );

    const result = await loginRequest('admin@x.test', 'secret');
    expect(result.accessToken).toBe('at');

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/admin/auth/login');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({
      email: 'admin@x.test',
      password: 'secret',
    });
  });

  it('throws ApiClientError preserving the server code', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(401, {
        ok: false,
        error: { code: 'unauthorized', message: 'Invalid email or password' },
      }),
    );

    await expect(loginRequest('admin@x.test', 'bad')).rejects.toMatchObject({
      code: 'unauthorized',
      status: 401,
    });
    await expect(loginRequest('admin@x.test', 'bad')).rejects.toBeInstanceOf(
      ApiClientError,
    );
  });
});

describe('authed calls send the bearer header', () => {
  it('fetchProfile sends Authorization', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        ok: true,
        data: {
          id: 'u1',
          email: 'a@x.test',
          displayName: 'A',
          tenantId: null,
          status: 'active',
          permissions: ['manage_sites'],
          accessibleSites: [],
          isPlatformAdmin: true,
        },
      }),
    );

    const profile = await fetchProfile('tok123');
    expect(profile.email).toBe('a@x.test');
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init.headers.authorization).toBe('Bearer tok123');
  });

  it('logoutRequest sends Authorization', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, { ok: true, data: { loggedOut: true } }),
    );
    await logoutRequest('tok123');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/admin/auth/logout');
    expect(init.method).toBe('POST');
    expect(init.headers.authorization).toBe('Bearer tok123');
  });
});
