/**
 * Agent onboarding admin API (Phase 7).
 *
 * Lists the active site's API keys (name + scope, never a secret) so the user
 * can pick one, then fetches the generated onboarding guide for that key.
 */

import { apiRequest } from '../../api/client.js';

export interface ApiKeySummary {
  id: string;
  name: string;
  scope: string[];
  enabled: boolean;
}

export interface OnboardingGuide {
  site: { name: string; slug: string };
  markdown: string;
}

/** Lists API keys for the active site (no plaintext/hash). */
export async function fetchApiKeys(
  token: string,
  siteId: string,
): Promise<{ items: ApiKeySummary[] }> {
  return apiRequest<{ items: ApiKeySummary[] }>('/api/admin/api-keys', {
    token,
    tenantId: siteId,
  });
}

/** Fetches the onboarding guide for one key. */
export async function fetchOnboarding(
  token: string,
  siteId: string,
  keyId: string,
): Promise<OnboardingGuide> {
  return apiRequest<OnboardingGuide>(`/api/admin/onboarding/${keyId}`, {
    token,
    tenantId: siteId,
  });
}
