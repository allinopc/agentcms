/**
 * Frontend (site) user identity lookups.
 *
 * Helpers for the Public API auth flow: find a user by a login identifier
 * (email, phone, or username) within a tenant, and by id. Frontend users are
 * tenant-scoped — the same email may exist on different sites — so every lookup
 * is bound to a tenant id.
 */

import { and, eq, or } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { frontendUsers, type FrontendUser } from '../db/schema/index.js';

/**
 * Finds a frontend user on a site by an identifier that may be their email,
 * phone, or username. Returns undefined when no match exists.
 */
export async function findFrontendUserByIdentifier(
  db: Database,
  tenantId: string,
  identifier: string,
): Promise<FrontendUser | undefined> {
  const value = identifier.trim();
  if (!value) return undefined;
  const [row] = await db
    .select()
    .from(frontendUsers)
    .where(
      and(
        eq(frontendUsers.tenantId, tenantId),
        or(
          eq(frontendUsers.email, value),
          eq(frontendUsers.phone, value),
          eq(frontendUsers.username, value),
        ),
      ),
    )
    .limit(1);
  return row;
}

/** Finds a frontend user by id (used after refresh-token rotation). */
export async function findFrontendUserById(
  db: Database,
  id: string,
): Promise<FrontendUser | undefined> {
  const [row] = await db
    .select()
    .from(frontendUsers)
    .where(eq(frontendUsers.id, id))
    .limit(1);
  return row;
}
