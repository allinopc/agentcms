/**
 * Operation logs.
 *
 * Audit trail of significant actions. Records the actor (admin / frontend_user
 * / agent), tenant scope, action, target resource, result, and arbitrary
 * metadata. Append-only.
 */

import { pgTable, text, uuid, jsonb, index } from 'drizzle-orm/pg-core';
import { primaryId, createdAt } from './_shared.js';
import { tenants } from './tenants.js';

export const operationLogs = pgTable(
  'operation_logs',
  {
    id: primaryId(),
    /** Tenant scope; NULL only for platform-level actions by super admins. */
    tenantId: uuid('tenant_id').references(() => tenants.id, {
      onDelete: 'cascade',
    }),
    /** admin | frontend_user | agent */
    actorType: text('actor_type').notNull(),
    actorId: uuid('actor_id'),
    /** Action key, e.g. "content.create_draft", "api_key.disable". */
    action: text('action').notNull(),
    /** Resource type, e.g. "content_entry", "api_key". */
    resourceType: text('resource_type'),
    resourceId: uuid('resource_id'),
    /** "success" | "failure". */
    result: text('result').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (table) => [
    index('operation_logs_tenant_idx').on(table.tenantId),
    index('operation_logs_resource_idx').on(
      table.resourceType,
      table.resourceId,
    ),
  ],
);

export type OperationLog = typeof operationLogs.$inferSelect;
export type NewOperationLog = typeof operationLogs.$inferInsert;
