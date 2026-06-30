/**
 * Membership plan + grant query/mutation hooks.
 *
 * Loads the active site's plans via TanStack Query (disabled until token + site
 * exist) and exposes create/update plan + grant/cancel membership mutations that
 * invalidate the relevant caches (plan list, and the user detail for grants).
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchMembershipPlans,
  createMembershipPlan,
  updateMembershipPlan,
  deleteMembershipPlan,
  grantMembership,
  cancelMembership,
  type MembershipPlan,
  type CreatePlanInput,
  type UpdatePlanInput,
} from './api.js';
import { useSessionStore } from '../../store/session.js';

export function useMembershipPlans() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<{ items: MembershipPlan[] }>({
    queryKey: ['membership-plans', siteId],
    queryFn: () => fetchMembershipPlans(token as string, siteId as string),
    enabled: Boolean(token) && Boolean(siteId),
  });
}

export function useCreateMembershipPlan() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreatePlanInput) =>
      createMembershipPlan(token as string, siteId as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['membership-plans', siteId],
      });
    },
  });
}

export function useUpdateMembershipPlan() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      planId,
      input,
    }: {
      planId: string;
      input: UpdatePlanInput;
    }) =>
      updateMembershipPlan(token as string, siteId as string, planId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['membership-plans', siteId],
      });
    },
  });
}

export function useDeleteMembershipPlan() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (planId: string) =>
      deleteMembershipPlan(token as string, siteId as string, planId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['membership-plans', siteId],
      });
    },
  });
}

export function useGrantMembership() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, planId }: { userId: string; planId: string }) =>
      grantMembership(token as string, siteId as string, userId, planId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['frontend-user'] });
    },
  });
}

export function useCancelMembership() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      userId,
      membershipId,
    }: {
      userId: string;
      membershipId: string;
    }) =>
      cancelMembership(token as string, siteId as string, userId, membershipId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['frontend-user'] });
    },
  });
}
