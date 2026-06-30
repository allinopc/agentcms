/**
 * Tenants (sites) table.
 *
 * Each row is a managed site. One backend instance serves many sites; almost
 * every other business table carries a `tenant_id` referencing this table.
 * The tenant is its own tenant scope (no `tenant_id` column on itself).
 */

import { pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { primaryId, createdAt, updatedAt } from './_shared.js';
import { TenantStatus } from '@agentcms/shared';

export const tenants = pgTable(
  'tenants',
  {
    id: primaryId(),
    name: text('name').notNull(),
    /** URL-safe identifier, globally unique. */
    slug: text('slug').notNull(),
    /** Optional custom domain (placeholder; routing wired later). */
    domain: text('domain'),
    /** Lifecycle status: active | disabled. */
    status: text('status').notNull().default(TenantStatus.Active),
    /** Default content locale, e.g. "en", "zh-CN". */
    defaultLocale: text('default_locale').notNull().default('en'),
    /** IANA timezone for display; storage is always UTC. */
    timezone: text('timezone').notNull().default('UTC'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [uniqueIndex('tenants_slug_unique').on(table.slug)],
);

export type Tenant = typeof tenants.$inferSelect;
export type NewTenant = typeof tenants.$inferInsert;
