/**
 * Order query + mutation hooks.
 *
 * Loads the active site's orders via TanStack Query (disabled until token + site
 * exist) and exposes confirm/close/remark mutations that invalidate the order
 * list on success.
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchOrders,
  fetchOrder,
  confirmOrder,
  closeOrder,
  setOrderRemark,
  type Order,
  type OrderDetail,
} from './api.js';
import { useSessionStore } from '../../store/session.js';

export function useOrders(status?: string) {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<{ items: Order[] }>({
    queryKey: ['orders', siteId, status ?? null],
    queryFn: () =>
      fetchOrders(token as string, siteId as string, { status }),
    enabled: Boolean(token) && Boolean(siteId),
  });
}

export function useOrder(orderId: string | undefined) {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<OrderDetail>({
    queryKey: ['order', siteId, orderId],
    queryFn: () =>
      fetchOrder(token as string, siteId as string, orderId as string),
    enabled: Boolean(token) && Boolean(siteId) && Boolean(orderId),
  });
}

export function useConfirmOrder() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (orderId: string) =>
      confirmOrder(token as string, siteId as string, orderId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['orders', siteId] });
      void queryClient.invalidateQueries({ queryKey: ['order', siteId] });
    },
  });
}

export function useCloseOrder() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (orderId: string) =>
      closeOrder(token as string, siteId as string, orderId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['orders', siteId] });
      void queryClient.invalidateQueries({ queryKey: ['order', siteId] });
    },
  });
}

export function useSetOrderRemark() {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, remark }: { orderId: string; remark: string }) =>
      setOrderRemark(token as string, siteId as string, orderId, remark),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['orders', siteId] });
      void queryClient.invalidateQueries({ queryKey: ['order', siteId] });
    },
  });
}
