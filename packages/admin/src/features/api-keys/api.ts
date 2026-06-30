/**
 * Admin API key management API calls.
 *
 * Mirrors the backend `routes/admin/api-keys.ts` wire contract. List reuses the
 * onboarding summary shape; create returns the plaintext key exactly once.
 */

import { apiRequest } from '../../api/client.js';
import type { ApiKeySummary } from '../onboarding/api.js';

export type { ApiKeySummary };

export interface CreatedApiKey {
  /** Plaintext key — shown to the user exactly once, never retrievable again. */
  key: string;
  id: string;
  name: string;
  scope: string[];
  expiresAt: string | null;
}

/** Lists API keys for the active site (no plaintext/hash). */
export async function listApiKeys(
  token: string,
  siteId: string,
): Promise<{ items: ApiKeySummary[] }> {
  return apiRequest<{ items: ApiKeySummary[] }>('/api/admin/api-keys', {
    token,
    tenantId: siteId,
  });
}

/** Creates a scoped API key; the plaintext is returned once. */
export async function createApiKey(
  token: string,
  siteId: string,
  input: { name: string; scope: string[] },
): Promise<CreatedApiKey> {
  return apiRequest<CreatedApiKey>('/api/admin/api-keys', {
    method: 'POST',
    token,
    tenantId: siteId,
    body: input,
  });
}

/** Disables an API key. */
export async function disableApiKey(
  token: string,
  siteId: string,
  id: string,
): Promise<{ id: string; enabled: boolean }> {
  return apiRequest<{ id: string; enabled: boolean }>(
    `/api/admin/api-keys/${id}/disable`,
    { method: 'POST', token, tenantId: siteId },
  );
}
