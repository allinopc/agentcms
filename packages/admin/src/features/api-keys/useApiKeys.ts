/**
 * API key query + mutation hooks.
 *
 * Lists the active site's keys; create/disable invalidate the list on success.
 * All disabled until token + site exist.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listApiKeys,
  createApiKey,
  disableApiKey,
  type ApiKeySummary,
  type CreatedApiKey,
} from './api.js';
import { useSessionStore } from '../../store/session.js';

export function useApiKeyList() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<{ items: ApiKeySummary[] }>({
    queryKey: ['api-keys', siteId],
    queryFn: () => listApiKeys(token as string, siteId as string),
    enabled: Boolean(token) && Boolean(siteId),
  });
}

export function useCreateApiKey() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation<CreatedApiKey, Error, { name: string; scope: string[] }>({
    mutationFn: (input) =>
      createApiKey(token as string, siteId as string, input),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ['api-keys', siteId] }),
  });
}

export function useDisableApiKey() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation<{ id: string; enabled: boolean }, Error, string>({
    mutationFn: (id) => disableApiKey(token as string, siteId as string, id),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ['api-keys', siteId] }),
  });
}
