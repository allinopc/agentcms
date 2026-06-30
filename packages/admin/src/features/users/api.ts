/**
 * Frontend-user (site user) admin API types + calls.
 *
 * Mirrors the backend `serialize` shape from `routes/admin/users.ts`. Every
 * call is tenant-scoped via the active site id (x-tenant-id) and requires the
 * auth token.
 */

import { apiRequest } from '../../api/client.js';
import type { MembershipRecord } from '../membership/api.js';

export interface FrontendUser {
  id: string;
  email: string | null;
  phone: string | null;
  username: string | null;
  nickname: string | null;
  avatar: string | null;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface FrontendUserDetail extends FrontendUser {
  /** Derived membership status (none/active/expired/cancelled/permanent). */
  membershipStatus: string;
  /** The user's membership records (newest first). */
  memberships: MembershipRecord[];
}

export interface ListUsersResponse {
  items: FrontendUser[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ListUsersParams {
  status?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

/** Lists site users for the active site with optional filters. */
export async function fetchFrontendUsers(
  token: string,
  siteId: string,
  params: ListUsersParams = {},
): Promise<ListUsersResponse> {
  const query = new URLSearchParams();
  if (params.status) query.set('status', params.status);
  if (params.q) query.set('q', params.q);
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  const qs = query.toString();
  return apiRequest<ListUsersResponse>(
    `/api/admin/users${qs ? `?${qs}` : ''}`,
    { token, tenantId: siteId },
  );
}

/** Fetches a single site user (with the membership entry point). */
export async function fetchFrontendUser(
  token: string,
  siteId: string,
  userId: string,
): Promise<FrontendUserDetail> {
  return apiRequest<FrontendUserDetail>(`/api/admin/users/${userId}`, {
    token,
    tenantId: siteId,
  });
}

/** Disables a site user. */
export async function disableFrontendUser(
  token: string,
  siteId: string,
  userId: string,
): Promise<FrontendUser> {
  return apiRequest<FrontendUser>(`/api/admin/users/${userId}/disable`, {
    method: 'POST',
    token,
    tenantId: siteId,
  });
}

/** Enables a site user. */
export async function enableFrontendUser(
  token: string,
  siteId: string,
  userId: string,
): Promise<FrontendUser> {
  return apiRequest<FrontendUser>(`/api/admin/users/${userId}/enable`, {
    method: 'POST',
    token,
    tenantId: siteId,
  });
}
