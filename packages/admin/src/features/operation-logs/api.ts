/**
 * Operation-log (audit trail) admin API types + calls.
 *
 * Mirrors the backend serialize shape from `routes/admin/operation-logs.ts`.
 * Read-only; every call is tenant-scoped via the active site id and requires
 * an auth token.
 */

import { apiRequest } from '../../api/client.js';

export interface OperationLog {
  id: string;
  actorType: string;
  actorId: string | null;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  result: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface OperationLogPage {
  items: OperationLog[];
  total: number;
  page: number;
  pageSize: number;
}

export interface OperationLogFilters {
  action?: string;
  actorType?: string;
  result?: string;
  page?: number;
  pageSize?: number;
}

/** Lists audit entries for the active site, filtered + paginated. */
export async function fetchOperationLogs(
  token: string,
  siteId: string,
  filters: OperationLogFilters = {},
): Promise<OperationLogPage> {
  const qs = new URLSearchParams();
  if (filters.action) qs.set('action', filters.action);
  if (filters.actorType) qs.set('actorType', filters.actorType);
  if (filters.result) qs.set('result', filters.result);
  if (filters.page) qs.set('page', String(filters.page));
  if (filters.pageSize) qs.set('pageSize', String(filters.pageSize));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiRequest<OperationLogPage>(`/api/admin/operation-logs${suffix}`, {
    token,
    tenantId: siteId,
  });
}
