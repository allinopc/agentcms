/**
 * Content-entry query + mutation hooks.
 *
 * Loads the active site's entries via TanStack Query (disabled until both token
 * and site exist) and exposes mutations for create/submit/publish that
 * invalidate the list on success.
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchContentEntries,
  fetchContentEntry,
  fetchContentVersions,
  createDraftRequest,
  updateDraftRequest,
  setEntryTaxonomy,
  submitForReviewRequest,
  publishRequest,
  schedulePublishRequest,
  cancelScheduleRequest,
  type ContentEntry,
  type ContentEntryDetail,
  type ContentVersion,
  type CreateDraftPayload,
  type UpdateDraftPayload,
} from './api.js';
import { useSessionStore } from '../../store/session.js';

export function useContentEntries(modelId?: string) {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<ContentEntry[]>({
    queryKey: ['content-entries', siteId, modelId ?? null],
    queryFn: () =>
      fetchContentEntries(token as string, siteId as string, modelId),
    enabled: Boolean(token) && Boolean(siteId),
  });
}

export function useContentEntry(entryId: string | undefined) {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<ContentEntryDetail>({
    queryKey: ['content-entry', siteId, entryId],
    queryFn: () =>
      fetchContentEntry(token as string, siteId as string, entryId as string),
    enabled: Boolean(token) && Boolean(siteId) && Boolean(entryId),
  });
}

export function useContentVersions(entryId: string | undefined) {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<ContentVersion[]>({
    queryKey: ['content-versions', siteId, entryId],
    queryFn: () =>
      fetchContentVersions(token as string, siteId as string, entryId as string),
    enabled: Boolean(token) && Boolean(siteId) && Boolean(entryId),
  });
}

export function useCreateDraft() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateDraftPayload) =>
      createDraftRequest(token as string, siteId as string, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['content-entries', siteId],
      });
    },
  });
}

export function useUpdateDraft(entryId: string) {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: UpdateDraftPayload) =>
      updateDraftRequest(token as string, siteId as string, entryId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['content-entries', siteId],
      });
      void queryClient.invalidateQueries({ queryKey: ['content-entry'] });
      void queryClient.invalidateQueries({ queryKey: ['content-versions'] });
    },
  });
}

export function useSetEntryTaxonomy(entryId: string) {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { categoryIds: string[]; tagIds: string[] }) =>
      setEntryTaxonomy(token as string, siteId as string, entryId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['content-entry'] });
    },
  });
}

export function useSubmitForReview() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (entryId: string) =>
      submitForReviewRequest(token as string, siteId as string, entryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['content-entries', siteId],
      });
      void queryClient.invalidateQueries({ queryKey: ['content-entry'] });
    },
  });
}

export function usePublish() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (entryId: string) =>
      publishRequest(token as string, siteId as string, entryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['content-entries', siteId],
      });
      void queryClient.invalidateQueries({ queryKey: ['content-entry'] });
    },
  });
}

export function useSchedulePublish() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { entryId: string; scheduledAt: string }) =>
      schedulePublishRequest(
        token as string,
        siteId as string,
        input.entryId,
        input.scheduledAt,
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['content-entries', siteId],
      });
      void queryClient.invalidateQueries({ queryKey: ['content-entry'] });
    },
  });
}

export function useCancelSchedule() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (entryId: string) =>
      cancelScheduleRequest(token as string, siteId as string, entryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['content-entries', siteId],
      });
      void queryClient.invalidateQueries({ queryKey: ['content-entry'] });
    },
  });
}
