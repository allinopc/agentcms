/**
 * Membership plans (Phase 3, design document section 4).
 *
 * A purchasable/grantable plan scoped to a site (tenant). The plan `type`
 * (free | monthly | yearly | permanent) drives validity duration via the shared
 * membership domain logic. Price is stored in integer minor units (cents) to
 * avoid float drift. Slug is unique per tenant.
 */

import {
  pgTable,
  text,
  uuid,
  integer,
  boolean,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { primaryId, createdAt, updatedAt } from './_shared.js';
import { tenants } from './tenants.js';

export const membershipPlans = pgTable(
  'membership_plans',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Stable per-tenant identifier (used by content required_plan_id linkage). */
    slug: text('slug').notNull(),
    /** free | monthly | yearly | permanent */
    type: text('type').notNull(),
    /** Price in minor units (cents). 0 for free plans. */
    priceCents: integer('price_cents').notNull().default(0),
    /** Plan description (admin/marketing copy). */
    description: text('description'),
    /** Benefits / entitlements copy. */
    benefits: text('benefits'),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('membership_plans_tenant_slug_unique').on(
      table.tenantId,
      table.slug,
    ),
  ],
);

export type MembershipPlan = typeof membershipPlans.$inferSelect;
export type NewMembershipPlan = typeof membershipPlans.$inferInsert;
