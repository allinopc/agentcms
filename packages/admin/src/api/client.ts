/**
 * Minimal typed API client for the admin SPA.
 *
 * Wraps fetch against the backend's shared `ApiResponse` envelope: success
 * unwraps to `data`, errors throw an `ApiClientError` carrying the stable
 * code/message. The bearer token and active site are injected per call so the
 * caller controls auth/tenant context.
 */

import type { ApiResponse } from '@agentcms/shared';
import { translateApiMessage } from './errorMessages.js';

export class ApiClientError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string | null;
  tenantId?: string | null;
  signal?: AbortSignal;
}

/**
 * Called when an authenticated request (one that carried a bearer token) is
 * rejected with 401 that we could NOT recover from via refresh — i.e. the
 * session is truly dead (refresh token also expired/revoked). The app registers
 * a handler at startup to clear the session and redirect to login. Kept as a
 * registerable callback so this module need not import the store (would cycle).
 */
let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

/**
 * Exchanges the stored refresh token for a fresh access token. Registered at
 * startup (main.tsx) so this module needn't import the auth API or the store.
 * Returns the new access token, or null when refresh is impossible (no refresh
 * token, or it was rejected). Same registerable-callback reason as above.
 */
let tokenRefresher: (() => Promise<string | null>) | null = null;

export function setTokenRefresher(
  refresher: (() => Promise<string | null>) | null,
): void {
  tokenRefresher = refresher;
}

/**
 * Triggers the registered refresher to exchange the stored refresh token for a
 * fresh access token. Used on app load (RequireAuth) to re-derive the in-memory
 * access token after a reload. Shares the single in-flight refresh registered in
 * main.tsx (so concurrent callers rotate the single-use refresh token once).
 * Returns null when no refresher is registered or refresh is impossible.
 */
export async function refreshAccessToken(): Promise<string | null> {
  if (!tokenRefresher) return null;
  return tokenRefresher();
}

/** Performs a JSON request and unwraps the shared response envelope. */
export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  let res = await rawRequest(path, options);

  // A 401 on a request we authenticated means the access token is dead. Try a
  // one-shot refresh (refresh-token rotation) and replay the request with the
  // new token before giving up. Only the truly-unrecoverable case (no refresher
  // or refresh rejected) drops the session. Unauthenticated 401s (e.g. a
  // bad-password login) carry no token and are left for the caller to surface.
  if (res.status === 401 && options.token && tokenRefresher) {
    const fresh = await tokenRefresher();
    if (fresh) {
      res = await rawRequest(path, { ...options, token: fresh });
    }
    if (res.status === 401) {
      unauthorizedHandler?.();
    }
  } else if (res.status === 401 && options.token) {
    unauthorizedHandler?.();
  }

  let parsed: ApiResponse<T> | null = null;
  try {
    parsed = (await res.json()) as ApiResponse<T>;
  } catch {
    throw new ApiClientError(
      'internal_error',
      `Unexpected non-JSON response (${res.status})`,
      res.status,
    );
  }

  if (!parsed.ok) {
    throw new ApiClientError(
      parsed.error.code,
      translateApiMessage(parsed.error.message),
      res.status,
    );
  }
  return parsed.data;
}

/** Issues the HTTP request and returns the raw Response (no envelope parsing). */
async function rawRequest(
  path: string,
  options: RequestOptions,
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (options.token) {
    headers['authorization'] = `Bearer ${options.token}`;
  }
  if (options.tenantId) {
    headers['x-tenant-id'] = options.tenantId;
  }

  return fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });
}
