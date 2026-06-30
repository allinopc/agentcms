/**
 * Category + tag query/mutation hooks. Site-scoped via session store; queries
 * disabled until token + site exist. Mutations invalidate their list on success.
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchCategories,
  createCategory,
  deleteCategory,
  fetchTags,
  createTag,
  deleteTag,
  type Category,
  type Tag,
} from './api.js';
import { useSessionStore } from '../../store/session.js';

export function useCategories() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<Category[]>({
    queryKey: ['categories', siteId],
    queryFn: () => fetchCategories(token as string, siteId as string),
    enabled: Boolean(token) && Boolean(siteId),
  });
}

export function useTags() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<Tag[]>({
    queryKey: ['tags', siteId],
    queryFn: () => fetchTags(token as string, siteId as string),
    enabled: Boolean(token) && Boolean(siteId),
  });
}

export function useCreateCategory() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; slug: string }) =>
      createCategory(token as string, siteId as string, input),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: ['categories', siteId] }),
  });
}

export function useDeleteCategory() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      deleteCategory(token as string, siteId as string, id),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: ['categories', siteId] }),
  });
}

export function useCreateTag() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; slug: string }) =>
      createTag(token as string, siteId as string, input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['tags', siteId] }),
  });
}

export function useDeleteTag() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteTag(token as string, siteId as string, id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['tags', siteId] }),
  });
}
