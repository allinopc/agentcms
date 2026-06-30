/**
 * apiRequest 401 handling tests.
 *
 * Confirms the registered unauthorized handler fires only when an authenticated
 * request (one carrying a bearer token) is rejected with 401 — an
 * unauthenticated 401 (e.g. a bad-password login) must not trigger it.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { apiRequest, setUnauthorizedHandler } from './client.js';

function jsonResponse(status: number, payload: unknown): Response {
  return { status, json: async () => payload } as unknown as Response;
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  setUnauthorizedHandler(null);
});

describe('apiRequest 401 handling', () => {
  it('fires the handler on a 401 for an authenticated request', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    fetchMock.mockResolvedValue(
      jsonResponse(401, {
        ok: false,
        error: { code: 'unauthorized', message: 'expired' },
      }),
    );

    await expect(
      apiRequest('/api/admin/sites', { token: 'dead' }),
    ).rejects.toMatchObject({ code: 'unauthorized', status: 401 });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('does not fire the handler on a 401 for an unauthenticated request', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    fetchMock.mockResolvedValue(
      jsonResponse(401, {
        ok: false,
        error: { code: 'unauthorized', message: 'Invalid email or password' },
      }),
    );

    await expect(
      apiRequest('/api/admin/auth/login', { method: 'POST', body: {} }),
    ).rejects.toMatchObject({ code: 'unauthorized', status: 401 });
    expect(handler).not.toHaveBeenCalled();
  });

  it('does not fire the handler on a successful authenticated request', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    fetchMock.mockResolvedValue(
      jsonResponse(200, { ok: true, data: { items: [] } }),
    );

    await apiRequest('/api/admin/sites', { token: 'good' });
    expect(handler).not.toHaveBeenCalled();
  });
});
