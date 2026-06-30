/**
 * Admin authentication API calls.
 *
 * Mirrors the backend `routes/admin/auth.ts` wire contract. Login/refresh
 * return tokens; `/me` returns the current admin profile + accessible sites;
 * logout revokes refresh tokens server-side. Tokens are handled by the caller
 * (the session store) — these functions only speak HTTP.
 */

import { apiRequest } from './client.js';
import type { Site } from './sites.js';

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
}

export interface AdminProfile {
  id: string;
  email: string;
  displayName: string | null;
  tenantId: string | null;
  status: string;
  permissions: string[];
  accessibleSites: Site[];
  isPlatformAdmin: boolean;
}

/** Authenticates with email + password; returns access + refresh tokens. */
export async function loginRequest(
  email: string,
  password: string,
): Promise<LoginResult> {
  return apiRequest<LoginResult>('/api/admin/auth/login', {
    method: 'POST',
    body: { email, password },
  });
}

/** Rotates a refresh token for a fresh access + refresh token pair. */
export async function refreshRequest(
  refreshToken: string,
): Promise<LoginResult> {
  return apiRequest<LoginResult>('/api/admin/auth/refresh', {
    method: 'POST',
    body: { refreshToken },
  });
}

/** Loads the current admin profile + accessible sites. */
export async function fetchProfile(token: string): Promise<AdminProfile> {
  return apiRequest<AdminProfile>('/api/admin/auth/me', { token });
}

/** Revokes all refresh tokens for the current admin server-side. */
export async function logoutRequest(token: string): Promise<void> {
  await apiRequest<{ loggedOut: boolean }>('/api/admin/auth/logout', {
    method: 'POST',
    token,
  });
}
