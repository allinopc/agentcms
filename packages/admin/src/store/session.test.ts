/**
 * Session store persistence tests.
 *
 * The security-critical invariant: the access `token` must NEVER be written to
 * localStorage (it lives in memory only, re-derived from the refresh token on
 * load). A regression here would re-expose a broadly-used credential to any XSS
 * that can read localStorage.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { useSessionStore } from './session.js';

const STORAGE_KEY = 'agentcms-admin-session';

beforeEach(() => {
  localStorage.clear();
  useSessionStore.getState().clear();
});

describe('session store persistence', () => {
  it('never persists the access token to localStorage', () => {
    useSessionStore.getState().setToken('access-secret');
    useSessionStore.getState().setRefreshToken('refresh-secret');

    const raw = localStorage.getItem(STORAGE_KEY) ?? '';
    expect(raw).not.toContain('access-secret');
    // The whole persisted blob must have no `token` field at all.
    const persisted = JSON.parse(raw).state as Record<string, unknown>;
    expect(persisted).not.toHaveProperty('token');
  });

  it('persists the refresh token so a reload can re-derive access', () => {
    useSessionStore.getState().setRefreshToken('refresh-secret');
    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
      .state as Record<string, unknown>;
    expect(persisted.refreshToken).toBe('refresh-secret');
  });

  it('clear() wipes both tokens from memory and storage', () => {
    useSessionStore.getState().setToken('access-secret');
    useSessionStore.getState().setRefreshToken('refresh-secret');
    useSessionStore.getState().clear();

    expect(useSessionStore.getState().token).toBeNull();
    expect(useSessionStore.getState().refreshToken).toBeNull();
    const raw = localStorage.getItem(STORAGE_KEY) ?? '';
    expect(raw).not.toContain('refresh-secret');
  });
});
