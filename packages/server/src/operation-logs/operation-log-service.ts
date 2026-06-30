/**
 * Operation log service.
 *
 * Single entry point for writing the audit trail. Every significant write
 * (content lifecycle, API key management, …) records an actor, tenant scope,
 * action key, target resource, and a success/failure result with optional
 * metadata. Append-only; reads are provided for tests and the (future) audit UI.
 */

import { eq, and, desc, sql, type SQL } from 'drizzle-orm';
import { ActorType } from '@agentcms/shared';
import type { DbExecutor } from '../db/client.js';
import { operationLogs, type OperationLog } from '../db/schema/index.js';

export type OperationResult = 'success' | 'failure';

/** Filters + pagination for the tenant-scoped audit log list. */
export interface ListOperationLogsOptions {
  action?: string;
  actorType?: ActorType;
  result?: OperationResult;
  /** 1-based page number; defaults to 1. */
  page?: number;
  /** Page size; defaults to 20, capped at 100. */
  pageSize?: number;
}

export interface ListOperationLogsResult {
  items: OperationLog[];
  total: number;
  page: number;
  pageSize: number;
}

export interface RecordOperationInput {
  /** Tenant scope; null only for platform-level actions. */
  tenantId: string | null;
  actorType: ActorType;
  actorId: string | null;
  /** Action key, e.g. "content.create_draft", "api_key.disable". */
  action: string;
  resourceType?: string | null;
  resourceId?: string | null;
  result: OperationResult;
  metadata?: Record<string, unknown> | null;
}

export interface OperationLogService {
  record(input: RecordOperationInput): Promise<OperationLog>;
  listByResource(
    tenantId: string,
    resourceType: string,
    resourceId: string,
  ): Promise<OperationLog[]>;
  /** Tenant-scoped, filterable, paginated audit list (newest first). */
  list(
    tenantId: string,
    options?: ListOperationLogsOptions,
  ): Promise<ListOperationLogsResult>;
}

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

/** Builds the operation log service bound to a database (or transaction). */
export function createOperationLogService(db: DbExecutor): OperationLogService {
  return {
    async record(input) {
      const [row] = await db
        .insert(operationLogs)
        .values({
          tenantId: input.tenantId,
          actorType: input.actorType,
          actorId: input.actorId ?? null,
          action: input.action,
          resourceType: input.resourceType ?? null,
          resourceId: input.resourceId ?? null,
          result: input.result,
          metadata: input.metadata ?? null,
        })
        .returning();
      return row!;
    },

    async listByResource(tenantId, resourceType, resourceId) {
      return db
        .select()
        .from(operationLogs)
        .where(
          and(
            eq(operationLogs.tenantId, tenantId),
            eq(operationLogs.resourceType, resourceType),
            eq(operationLogs.resourceId, resourceId),
          ),
        )
        .orderBy(desc(operationLogs.createdAt));
    },

    async list(tenantId, options = {}) {
      const page = Math.max(1, Math.floor(options.page ?? 1));
      const pageSize = Math.min(
        MAX_PAGE_SIZE,
        Math.max(1, Math.floor(options.pageSize ?? DEFAULT_PAGE_SIZE)),
      );

      const conditions: SQL[] = [eq(operationLogs.tenantId, tenantId)];
      if (options.action) {
        conditions.push(eq(operationLogs.action, options.action));
      }
      if (options.actorType) {
        conditions.push(eq(operationLogs.actorType, options.actorType));
      }
      if (options.result) {
        conditions.push(eq(operationLogs.result, options.result));
      }
      const where = and(...conditions);

      const [countRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(operationLogs)
        .where(where);

      const items = await db
        .select()
        .from(operationLogs)
        .where(where)
        .orderBy(desc(operationLogs.createdAt))
        .limit(pageSize)
        .offset((page - 1) * pageSize);

      return { items, total: countRow?.count ?? 0, page, pageSize };
    },
  };
}
