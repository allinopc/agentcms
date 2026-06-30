/**
 * Site (tenant) service layer.
 *
 * Encapsulates site creation, lookup, and permission-scoped listing. A site is
 * a tenant; platform-level admins (tenant_id NULL) may see/manage every site,
 * while site-scoped admins see only the sites granted via `admin_user_sites`
 * (plus their home tenant).
 *
 * Slug uniqueness is enforced by a unique index; the service translates the
 * resulting database error into a domain `ConflictError`.
 */

import { eq, inArray, asc } from 'drizzle-orm';
import { TenantStatus } from '@agentcms/shared';
import type { Database } from '../db/client.js';
import { tenants, adminUserSites, type Tenant } from '../db/schema/index.js';
import { ConflictError, NotFoundError, ValidationError } from '../errors/app-error.js';

/** Slug must be URL-safe: lowercase alnum + hyphens, no leading/trailing dash. */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Valid lifecycle statuses; anything else is rejected (was silently stored). */
const SITE_STATUSES = new Set<string>(Object.values(TenantStatus));

/** Public wire shape for a site, shared by every admin route that returns one. */
export interface SerializedSite {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  status: string;
  defaultLocale: string;
  timezone: string;
}

/** Projects a site row to the public `Site` wire shape. */
export function serializeSite(site: SerializedSite): SerializedSite {
  return {
    id: site.id,
    name: site.name,
    slug: site.slug,
    domain: site.domain,
    status: site.status,
    defaultLocale: site.defaultLocale,
    timezone: site.timezone,
  };
}

export interface CreateSiteInput {
  name: string;
  slug: string;
  defaultLocale?: string;
  timezone?: string;
  status?: string;
}

/** Inserts a new site; throws ConflictError on duplicate slug. */
export async function createSite(
  db: Database,
  input: CreateSiteInput,
): Promise<Tenant> {
  const name = input.name?.trim() ?? '';
  const slug = input.slug?.trim() ?? '';
  const details: Record<string, string[]> = {};
  if (!name) details.name = ['required'];
  if (!slug) details.slug = ['required'];
  else if (!SLUG_RE.test(slug)) details.slug = ['invalid_format'];
  if (input.status !== undefined && !SITE_STATUSES.has(input.status.trim())) {
    details.status = ['invalid'];
  }
  if (Object.keys(details).length > 0) {
    throw new ValidationError('Invalid site payload', details);
  }

  // Pre-check keeps the common duplicate case as a clean 409 instead of relying
  // solely on the DB error string.
  const existing = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.slug, slug))
    .limit(1);
  if (existing.length > 0) {
    throw new ConflictError(`Site slug "${slug}" already exists`);
  }

  try {
    const [row] = await db
      .insert(tenants)
      .values({
        name,
        slug,
        defaultLocale: input.defaultLocale?.trim() || undefined,
        timezone: input.timezone?.trim() || undefined,
        status: input.status?.trim() || undefined,
      })
      .returning();
    return row!;
  } catch (err) {
    // Unique-violation safety net for a race between pre-check and insert.
    if (isUniqueViolation(err)) {
      throw new ConflictError(`Site slug "${slug}" already exists`);
    }
    throw err;
  }
}

export interface UpdateSiteInput {
  name?: string;
  domain?: string | null;
  defaultLocale?: string;
  timezone?: string;
  status?: string;
}

/**
 * Partially updates a site's general settings. Slug is intentionally immutable
 * here (it identifies the tenant and may be referenced externally). Returns the
 * updated row, or undefined when no site matches the id.
 */
export async function updateSite(
  db: Database,
  id: string,
  input: UpdateSiteInput,
): Promise<Tenant | undefined> {
  const patch: Partial<typeof tenants.$inferInsert> = {};
  const details: Record<string, string[]> = {};

  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) details.name = ['required'];
    else patch.name = name;
  }
  if (input.domain !== undefined) {
    // Empty string clears the domain back to null.
    const domain = input.domain === null ? null : input.domain.trim();
    patch.domain = domain ? domain : null;
  }
  if (input.defaultLocale !== undefined) {
    const locale = input.defaultLocale.trim();
    if (locale) patch.defaultLocale = locale;
  }
  if (input.timezone !== undefined) {
    const tz = input.timezone.trim();
    if (tz) patch.timezone = tz;
  }
  if (input.status !== undefined) {
    const status = input.status.trim();
    if (status && !SITE_STATUSES.has(status)) {
      details.status = ['invalid'];
    } else if (status) {
      patch.status = status;
    }
  }

  if (Object.keys(details).length > 0) {
    throw new ValidationError('Invalid site payload', details);
  }
  if (Object.keys(patch).length === 0) {
    // Nothing to change — return the current row unchanged.
    return getSiteById(db, id);
  }

  patch.updatedAt = new Date();
  const [row] = await db
    .update(tenants)
    .set(patch)
    .where(eq(tenants.id, id))
    .returning();
  return row;
}

/** Returns a single site by id, or undefined. */
export async function getSiteById(
  db: Database,
  id: string,
): Promise<Tenant | undefined> {
  const [row] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.id, id))
    .limit(1);
  return row;
}

/**
 * Permanently deletes a site and EVERYTHING scoped to it — content, models,
 * media, orders, payments, frontend users, memberships, roles, and all
 * per-tenant payment/SMTP configs all cascade via FK onDelete. Irreversible.
 *
 * The caller must pass the site's own slug as `confirmSlug`; a mismatch is a
 * ValidationError. This is the server-side guard behind the admin UI's
 * type-the-name confirmation, so a stray DELETE can't wipe a site by id alone.
 */
export async function deleteSite(
  db: Database,
  id: string,
  confirmSlug: string,
): Promise<void> {
  const site = await getSiteById(db, id);
  if (!site) throw new NotFoundError('Site not found');
  if (confirmSlug !== site.slug) {
    throw new ValidationError('Site slug confirmation does not match', {
      confirm: ['mismatch'],
    });
  }
  await db.delete(tenants).where(eq(tenants.id, id));
}

/**
 * Lists the sites an admin may access.
 *
 * Platform-level admins (homeTenantId NULL) see all sites. Site-scoped admins
 * see their home tenant plus any explicit `admin_user_sites` grants.
 */
export async function listAccessibleSites(
  db: Database,
  admin: { id: string; tenantId: string | null },
): Promise<Tenant[]> {
  if (admin.tenantId === null) {
    return db.select().from(tenants).orderBy(asc(tenants.name));
  }

  const grants = await db
    .select({ tenantId: adminUserSites.tenantId })
    .from(adminUserSites)
    .where(eq(adminUserSites.adminUserId, admin.id));

  const ids = new Set<string>([admin.tenantId]);
  for (const g of grants) ids.add(g.tenantId);

  return db
    .select()
    .from(tenants)
    .where(inArray(tenants.id, [...ids]))
    .orderBy(asc(tenants.name));
}

/** Narrow check for a Postgres unique-constraint violation (SQLSTATE 23505). */
function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === '23505'
  );
}
