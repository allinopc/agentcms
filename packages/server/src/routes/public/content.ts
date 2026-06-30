/**
 * Public content read routes (Task 9.2).
 *
 * Mounted under `/api/public/content`. All routes resolve the tenant from the
 * `?site=<slug>` query parameter (phase-1 tenant resolution) and return only
 * published content. Access-level checks run per entry via `checkContentAccess`
 * against the current viewer (anonymous or a logged-in frontend user).
 *
 * - GET /                       — list published summaries (optionally ?model=, ?category=, ?tag=)
 * - GET /:modelSlug/:entrySlug  — single published entry detail (?locale=; password via x-content-password header or ?password=)
 *
 * The list endpoint omits per-entry access enforcement for gated items by
 * skipping them from the result; the detail endpoint returns 403 when the
 * viewer is not allowed, so a caller learns the resource exists but is gated.
 */

import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { apiSuccess } from '@agentcms/shared';
import type { AppBindings, FrontendUserContext } from '../../http/context.js';
import type { Services } from '../../services.js';
import {
  ValidationError,
  NotFoundError,
  ForbiddenError,
} from '../../errors/app-error.js';
import { tenants, type ContentEntry } from '../../db/schema/index.js';
import {
  listPublished,
  getPublishedBySlug,
  PUBLIC_LIST_MAX_PAGE_SIZE,
} from '../../public-content/public-content-service.js';
import { listPublishedByTaxonomy } from '../../content-taxonomy/content-taxonomy-service.js';
import { listPaidContentIds } from '../../payment/payment-service.js';
import {
  checkContentAccess,
  type Viewer,
} from '../../content-access/content-access-service.js';
import { findFrontendUserById } from '../../frontend-auth/frontend-identity.js';

const DEFAULT_LOCALE = 'default';

/** Compact list shape — no internal workflow fields. */
function toSummary(e: ContentEntry) {
  return {
    id: e.id,
    title: e.title,
    slug: e.slug,
    locale: e.locale,
    accessLevel: e.accessLevel,
    publishedAt: e.publishedAt ? e.publishedAt.toISOString() : null,
  };
}

/** Full detail shape for an allowed entry. */
function toDetail(e: ContentEntry) {
  return {
    ...toSummary(e),
    data: e.data,
  };
}

/**
 * Resolves the viewer for the resolved site. The frontend-auth token carries
 * its own tenantId; if it does not match the site being read, the viewer is
 * treated as anonymous (a token minted for site A does not authenticate against
 * site B). For a matching token we re-read the user's status from the DB so a
 * disabled account loses login-gated access immediately.
 */
async function resolveViewer(
  services: Services,
  ctx: FrontendUserContext | null | undefined,
  siteTenantId: string,
): Promise<Viewer> {
  if (!ctx || ctx.tenantId !== siteTenantId) return { user: null };
  const user = await findFrontendUserById(services.db, ctx.userId);
  if (!user || user.tenantId !== siteTenantId) return { user: null };

  // Resolve the membership snapshot in one query so member / specific_plan
  // checks are a pure function of the viewer (is-active + the set of active
  // plan ids held).
  const { isActiveMember, activePlanIds } =
    await services.memberships.resolveActivePlans(siteTenantId, user.id);

  // Resolve paid-content entitlements (paid orders) so the `paid` access level
  // is a pure function of the viewer.
  const paidContentIds = await listPaidContentIds(
    services.db,
    siteTenantId,
    user.id,
  );

  return {
    user: { id: user.id, tenantId: user.tenantId, status: user.status },
    membership: { isActiveMember, activePlanIds },
    paidContentIds,
  };
}

/** Resolves a tenant id from the `?site=` slug or throws. */
async function resolveSite(services: Services, slug: string | undefined) {
  if (!slug) {
    throw new ValidationError('site query parameter is required', {
      site: ['required'],
    });
  }
  const [site] = await services.db
    .select({ id: tenants.id, defaultLocale: tenants.defaultLocale })
    .from(tenants)
    .where(eq(tenants.slug, slug))
    .limit(1);
  if (!site) throw new NotFoundError('Site not found');
  return site;
}

export function createPublicContentRoutes(
  services: Services,
): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db } = services;

  // List published summaries. Gated entries the viewer cannot access are
  // filtered out (a listing should not advertise content the viewer can't open
  // — except password-protected items, which stay listed so a viewer knows to
  // supply a password on the detail call).
  router.get('/', async (c) => {
    const { id: tenantId } = await resolveSite(services, c.req.query('site'));
    const viewer = await resolveViewer(
      services,
      c.get('frontendUser'),
      tenantId,
    );

    const category = c.req.query('category');
    const tag = c.req.query('tag');
    const model = c.req.query('model');

    // Clamp pagination so a public read never loads the whole published set.
    const pageSize = Number.parseInt(c.req.query('pageSize') ?? '', 10);
    const page = Number.parseInt(c.req.query('page') ?? '', 10);
    const limit =
      Number.isFinite(pageSize) && pageSize > 0
        ? Math.min(pageSize, PUBLIC_LIST_MAX_PAGE_SIZE)
        : PUBLIC_LIST_MAX_PAGE_SIZE;
    const offset =
      Number.isFinite(page) && page > 1 ? (page - 1) * limit : 0;

    let entries: ContentEntry[];
    if (category || tag) {
      entries = await listPublishedByTaxonomy(db, tenantId, {
        categorySlug: category,
        tagSlug: tag,
      });
    } else {
      entries = await listPublished(db, tenantId, {
        modelSlug: model,
        limit,
        offset,
      });
    }

    const visible: ContentEntry[] = [];
    for (const entry of entries) {
      const decision = await checkContentAccess(entry, viewer);
      // Keep allowed items and password-gated items (caller may supply a
      // password on detail); hide login/commerce-gated items the viewer can't
      // open.
      if (decision.allowed || entry.accessLevel === 'password') {
        visible.push(entry);
      }
    }
    return c.json(apiSuccess({ items: visible.map(toSummary) }));
  });

  // Single entry detail with access enforcement.
  router.get('/:modelSlug/:entrySlug', async (c) => {
    const { id: tenantId, defaultLocale } = await resolveSite(
      services,
      c.req.query('site'),
    );
    const locale = c.req.query('locale') ?? DEFAULT_LOCALE;
    const entry = await getPublishedBySlug(
      db,
      tenantId,
      c.req.param('modelSlug'),
      c.req.param('entrySlug'),
      locale,
      defaultLocale,
    );
    if (!entry) throw new NotFoundError('Content not found');

    const viewer = await resolveViewer(
      services,
      c.get('frontendUser'),
      tenantId,
    );
    // Prefer the password from a request header so it doesn't leak via proxy
    // logs, browser history, or the Referer header the way a query parameter
    // does. The ?password= query is still accepted for back-compat.
    const password =
      c.req.header('x-content-password') ?? c.req.query('password');
    const decision = await checkContentAccess(entry, viewer, {
      password,
    });
    if (!decision.allowed) {
      throw new ForbiddenError(`Access denied: ${decision.reason}`);
    }

    return c.json(apiSuccess(toDetail(entry)));
  });

  return router;
}
