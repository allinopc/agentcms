/**
 * Media query + mutation hooks (Phase 5).
 *
 * Loads the active site's media via TanStack Query (disabled until token + site
 * exist) and exposes upload/delete mutations that invalidate the list on
 * success.
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchMedia,
  uploadMedia,
  deleteMedia,
  type MediaAsset,
} from './api.js';
import { useSessionStore } from '../../store/session.js';

export function useMedia() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<{ items: MediaAsset[] }>({
    queryKey: ['media', siteId],
    queryFn: () => fetchMedia(token as string, siteId as string),
    enabled: Boolean(token) && Boolean(siteId),
  });
}

export function useUploadMedia() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) =>
      uploadMedia(token as string, siteId as string, file),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['media', siteId] });
    },
  });
}

export function useDeleteMedia() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      deleteMedia(token as string, siteId as string, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['media', siteId] });
    },
  });
}
