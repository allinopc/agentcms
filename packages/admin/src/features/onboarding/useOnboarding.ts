/**
 * Onboarding query hooks (Phase 7).
 *
 * Loads the active site's API keys, then (when a key is selected) its
 * onboarding guide. Both disabled until token + site exist.
 */

import { useQuery } from '@tanstack/react-query';
import {
  fetchApiKeys,
  fetchOnboarding,
  type ApiKeySummary,
  type OnboardingGuide,
} from './api.js';
import { useSessionStore } from '../../store/session.js';

export function useApiKeys() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<{ items: ApiKeySummary[] }>({
    queryKey: ['api-keys', siteId],
    queryFn: () => fetchApiKeys(token as string, siteId as string),
    enabled: Boolean(token) && Boolean(siteId),
  });
}

export function useOnboarding(keyId: string | null) {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<OnboardingGuide>({
    queryKey: ['onboarding', siteId, keyId],
    queryFn: () =>
      fetchOnboarding(token as string, siteId as string, keyId as string),
    enabled: Boolean(token) && Boolean(siteId) && Boolean(keyId),
  });
}
