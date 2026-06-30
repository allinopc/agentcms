/**
 * Content-models query hook.
 *
 * Loads the active site's content models via TanStack Query. Disabled until
 * BOTH a token and a current site exist, so no request fires when no site is
 * selected (empty-state requirement).
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchContentModels,
  updateContentModelRequest,
  deleteContentModelRequest,
  type ContentModel,
  type UpdateContentModelPayload,
} from './api.js';
import { useSessionStore } from '../../store/session.js';

export function useContentModels() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<ContentModel[]>({
    queryKey: ['content-models', siteId],
    queryFn: () => fetchContentModels(token as string, siteId as string),
    enabled: Boolean(token) && Boolean(siteId),
  });
}

export function useUpdateContentModel() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: UpdateContentModelPayload;
    }) =>
      updateContentModelRequest(token as string, siteId as string, id, payload),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ['content-models', siteId] }),
  });
}

export function useDeleteContentModel() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      deleteContentModelRequest(token as string, siteId as string, id),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ['content-models', siteId] }),
  });
}
