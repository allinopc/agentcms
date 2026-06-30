/**
 * Frontend-user service — backend (admin) view (Phase 2, M15).
 *
 * Lets site operators list, inspect, and enable/disable the end users of a
 * site. Every operation is tenant-scoped: a query for one site can never see or
 * mutate another site's users. List supports an optional status filter, a
 * case-insensitive keyword match across email/phone/username/nickname, and
 * simple offset pagination.
 *
 * Returned shapes never include the password hash — callers serialize a safe
 * subset.
 */

import { and, eq, or, ilike, desc, sql } from 'drizzle-orm';
import { UserStatus } from '@agentcms/shared';
import type { Database } from '../db/client.js';
import { frontendUsers, type FrontendUser } from '../db/schema/index.js';
import { NotFoundError } from '../errors/app-error.js';

export interface ListFrontendUsersFilter {
  status?: string;
  /** Case-insensitive keyword across email/phone/username/nickname. */
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface ListFrontendUsersResult {
  items: FrontendUser[];
  total: number;
  page: number;
  pageSize: number;
}

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

/** Lists site users for a tenant with optional status/keyword filters. */
export async function listFrontendUsers(
  db: Database,
  tenantId: string,
  filter: ListFrontendUsersFilter = {},
): Promise<ListFrontendUsersResult> {
  const page = Math.max(1, filter.page ?? 1);
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, filter.pageSize ?? DEFAULT_PAGE_SIZE),
  );

  const conditions = [eq(frontendUsers.tenantId, tenantId)];
  if (filter.status) {
    conditions.push(eq(frontendUsers.status, filter.status));
  }
  const q = filter.q?.trim();
  if (q) {
    const like = `%${q}%`;
    conditions.push(
      or(
        ilike(frontendUsers.email, like),
        ilike(frontendUsers.phone, like),
        ilike(frontendUsers.username, like),
        ilike(frontendUsers.nickname, like),
      )!,
    );
  }

  const where = and(...conditions);

  const countRows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(frontendUsers)
    .where(where);
  const total = countRows[0]?.count ?? 0;

  const items = await db
    .select()
    .from(frontendUsers)
    .where(where)
    .orderBy(desc(frontendUsers.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return { items, total, page, pageSize };
}

/**
 * Fetches a single site user by id, scoped to a tenant. Returns undefined when
 * the user does not exist OR belongs to another tenant (callers map to 404 —
 * never reveal cross-tenant existence).
 */
export async function getFrontendUserById(
  db: Database,
  tenantId: string,
  id: string,
): Promise<FrontendUser | undefined> {
  const [row] = await db
    .select()
    .from(frontendUsers)
    .where(and(eq(frontendUsers.id, id), eq(frontendUsers.tenantId, tenantId)))
    .limit(1);
  return row;
}

/**
 * Sets a user's status (enable → active / disable → disabled), scoped to a
 * tenant. Throws NotFoundError when the user is absent or cross-tenant.
 */
export async function setFrontendUserStatus(
  db: Database,
  tenantId: string,
  id: string,
  status: typeof UserStatus.Active | typeof UserStatus.Disabled,
): Promise<FrontendUser> {
  const [row] = await db
    .update(frontendUsers)
    .set({ status })
    .where(and(eq(frontendUsers.id, id), eq(frontendUsers.tenantId, tenantId)))
    .returning();
  if (!row) {
    throw new NotFoundError('User not found');
  }
  return row;
}
