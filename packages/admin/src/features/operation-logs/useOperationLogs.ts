/**
 * Operation-log query hook.
 *
 * Loads the active site's audit entries via TanStack Query (disabled until
 * token + site exist). Filters + page are part of the query key so changing any
 * of them refetches. keepPreviousData keeps the table populated while paging.
 */

import { useQuery, keepPreviousData } from '@tanstack/react-query';
import {
  fetchOperationLogs,
  type OperationLogPage,
  type OperationLogFilters,
} from './api.js';
import { useSessionStore } from '../../store/session.js';

export function useOperationLogs(filters: OperationLogFilters) {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  return useQuery<OperationLogPage>({
    queryKey: ['operation-logs', siteId, filters],
    queryFn: () =>
      fetchOperationLogs(token as string, siteId as string, filters),
    enabled: Boolean(token) && Boolean(siteId),
    placeholderData: keepPreviousData,
  });
}
