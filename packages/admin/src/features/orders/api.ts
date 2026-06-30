/**
 * Order management admin API types + calls.
 *
 * Mirrors the backend serialize shapes from `routes/admin/orders.ts`. Every call
 * is tenant-scoped via the active site id and requires the auth token. Manual
 * confirmation maps to the `POST /:id/confirm` payment action.
 */

import { apiRequest } from '../../api/client.js';

export interface OrderPayment {
  id: string;
  platform: string;
  platformTxnId: string | null;
  amountCents: number;
  currency: string;
  status: string;
  paidAt: string | null;
  createdAt: string;
}

export interface Order {
  id: string;
  orderNo: string;
  userId: string;
  productType: string;
  productId: string;
  productName: string;
  amountCents: number;
  currency: string;
  paymentMethod: string | null;
  status: string;
  remark: string | null;
  paidAt: string | null;
  closedAt: string | null;
  createdAt: string;
}

export interface OrderDetail extends Order {
  payments: OrderPayment[];
}

/** Lists orders for the active site, optionally filtered by status/user. */
export async function fetchOrders(
  token: string,
  siteId: string,
  filters?: { status?: string; userId?: string },
): Promise<{ items: Order[] }> {
  const qs = new URLSearchParams();
  if (filters?.status) qs.set('status', filters.status);
  if (filters?.userId) qs.set('userId', filters.userId);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<{ items: Order[] }>(`/api/admin/orders${suffix}`, {
    token,
    tenantId: siteId,
  });
}

/** Fetches one order with its payment records. */
export async function fetchOrder(
  token: string,
  siteId: string,
  orderId: string,
): Promise<OrderDetail> {
  return apiRequest<OrderDetail>(`/api/admin/orders/${orderId}`, {
    token,
    tenantId: siteId,
  });
}

/** Confirms a pending order's payment manually → paid + entitlement grant. */
export async function confirmOrder(
  token: string,
  siteId: string,
  orderId: string,
  platformTxnId?: string,
): Promise<Order> {
  return apiRequest<Order>(`/api/admin/orders/${orderId}/confirm`, {
    method: 'POST',
    token,
    tenantId: siteId,
    body: platformTxnId ? { platformTxnId } : {},
  });
}

/** Closes a pending/failed order. */
export async function closeOrder(
  token: string,
  siteId: string,
  orderId: string,
): Promise<Order> {
  return apiRequest<Order>(`/api/admin/orders/${orderId}/close`, {
    method: 'POST',
    token,
    tenantId: siteId,
  });
}

/** Sets the admin remark on an order. */
export async function setOrderRemark(
  token: string,
  siteId: string,
  orderId: string,
  remark: string,
): Promise<Order> {
  return apiRequest<Order>(`/api/admin/orders/${orderId}/remark`, {
    method: 'POST',
    token,
    tenantId: siteId,
    body: { remark },
  });
}
