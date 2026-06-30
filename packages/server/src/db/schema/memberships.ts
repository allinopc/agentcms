/**
 * Memberships (Phase 3, design document section 4).
 *
 * One row per granted membership of a site user to a plan. The effective user
 * status is NOT stored here — it is derived at read time from these records +
 * the clock (see shared `deriveMembershipStatus`). `end_at` is null for
 * permanent/free plans (no expiry). `cancelled_at` is set when a membership is
 * revoked early.
 *
 * Phase 3 grants are created by an admin (manage_membership); Phase 4 payment
 * success will reuse the same grant path. Tenant-scoped via `tenant_id`.
 */

import { pgTable, uuid, timestamp, index } from 'drizzle-orm/pg-core';
import { primaryId, createdAt, updatedAt } from './_shared.js';
import { tenants } from './tenants.js';
import { frontendUsers } from './frontend-users.js';
import { membershipPlans } from './membership-plans.js';

export const memberships = pgTable(
  'memberships',
  {
    id: primaryId(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => frontendUsers.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => membershipPlans.id, { onDelete: 'restrict' }),
    startAt: timestamp('start_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    /** null = no expiry (permanent / free). */
    endAt: timestamp('end_at', { withTimezone: true, mode: 'date' }),
    /** Set when the membership was cancelled before its natural end. */
    cancelledAt: timestamp('cancelled_at', {
      withTimezone: true,
      mode: 'date',
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('memberships_user_idx').on(table.userId),
    index('memberships_tenant_idx').on(table.tenantId),
    index('memberships_plan_idx').on(table.planId),
  ],
);

export type Membership = typeof memberships.$inferSelect;
export type NewMembership = typeof memberships.$inferInsert;
