/**
 * Site-user query + mutation hooks.
 *
 * Loads the active site's end users via TanStack Query (disabled until both
 * token and site exist) and exposes enable/disable mutations that invalidate
 * the list + detail on success.
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchFrontendUsers,
  fetchFrontendUser,
  disableFrontendUser,
  enableFrontendUser,
  type ListUsersResponse,
  type ListUsersParams,
  type FrontendUserDetail,
} from './api.js';
import { useSessionStore } from '../../store/session.js';

export function useFrontendUsers(params: ListUsersParams = {}) {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<ListUsersResponse>({
    queryKey: ['frontend-users', siteId, params],
    queryFn: () =>
      fetchFrontendUsers(token as string, siteId as string, params),
    enabled: Boolean(token) && Boolean(siteId),
  });
}

export function useFrontendUser(userId: string | undefined) {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<FrontendUserDetail>({
    queryKey: ['frontend-user', siteId, userId],
    queryFn: () =>
      fetchFrontendUser(token as string, siteId as string, userId as string),
    enabled: Boolean(token) && Boolean(siteId) && Boolean(userId),
  });
}

export function useSetUserStatus() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, disable }: { userId: string; disable: boolean }) =>
      disable
        ? disableFrontendUser(token as string, siteId as string, userId)
        : enableFrontendUser(token as string, siteId as string, userId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['frontend-users', siteId],
      });
      void queryClient.invalidateQueries({ queryKey: ['frontend-user'] });
    },
  });
}
