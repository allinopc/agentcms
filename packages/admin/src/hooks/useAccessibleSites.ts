/**
 * Accessible-sites query hook.
 *
 * Loads the current admin's accessible sites via TanStack Query, keyed by the
 * auth token. Disabled until a token exists so an unauthenticated app does not
 * fire the request.
 */

import { useQuery } from '@tanstack/react-query';
import { fetchAccessibleSites, type Site } from '../api/sites.js';
import { useSessionStore } from '../store/session.js';

export function useAccessibleSites() {
  const token = useSessionStore((s) => s.token);
  return useQuery<Site[]>({
    queryKey: ['accessible-sites', token],
    queryFn: () => fetchAccessibleSites(token as string),
    enabled: Boolean(token),
  });
}
