/**
 * Admin content entry routes — draft/review/publish lifecycle.
 *
 * - GET  /            — list entries for the active site (?modelId= ?status=)
 * - GET  /:id         — entry detail (cross-tenant → 404)
 * - GET  /:id/versions— version history for an entry
 * - POST /            — create a draft (requires create_content)
 * - PATCH /:id        — update a draft (requires edit_content)
 * - POST /:id/submit  — submit for review (requires submit_review)
 * - POST /:id/publish — publish (requires publish_content)
 *
 * All routes run requireAdminAuth + resolveTenant. Publishing is gated by the
 * publish_content permission, which authors and the Agent role never hold, so
 * only editors/admins can publish.
 */

import { Hono } from 'hono';
import { apiSuccess, AdminPermission, ActorType } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import {
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../errors/app-error.js';
import { requireAdminAuth } from '../../middleware/require-admin-auth.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { resolveTenant } from '../../middleware/resolve-tenant.js';
import {
  type Actor,
} from '../../content-entries/content-entry-service.js';
import { createContentVersionService } from '../../content-versions/content-version-service.js';
import {
  setEntryCategories,
  setEntryTags,
  getEntryCategories,
  getEntryTags,
} from '../../content-taxonomy/content-taxonomy-service.js';
import type { ContentEntry, ContentVersion } from '../../db/schema/index.js';

interface CreateBody {
  modelId?: unknown;
  title?: unknown;
  slug?: unknown;
  locale?: unknown;
  data?: unknown;
  accessLevel?: unknown;
}

interface UpdateBody {
  title?: unknown;
  slug?: unknown;
  data?: unknown;
  accessLevel?: unknown;
}

function serializeEntry(e: ContentEntry) {
  return {
    id: e.id,
    tenantId: e.tenantId,
    modelId: e.modelId,
    entryGroupId: e.entryGroupId,
    title: e.title,
    slug: e.slug,
    locale: e.locale,
    data: e.data,
    status: e.status,
    reviewStatus: e.reviewStatus,
    accessLevel: e.accessLevel,
    authorId: e.authorId,
    scheduledAt: e.scheduledAt ? e.scheduledAt.toISOString() : null,
    publishedAt: e.publishedAt ? e.publishedAt.toISOString() : null,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

function serializeVersion(v: ContentVersion) {
  return {
    id: v.id,
    entryId: v.entryId,
    action: v.action,
    actorType: v.actorType,
    actorId: v.actorId,
    snapshot: v.snapshot,
    createdAt: v.createdAt,
  };
}

function activeSiteId(tenantId: string | null): string {
  if (!tenantId) throw new UnauthorizedError('No active site context');
  return tenantId;
}

export function createContentEntryRoutes(
  services: Services,
): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db, accessTokens } = services;
  const service = services.contentEntries;
  const versions = createContentVersionService(db);

  router.use('*', requireAdminAuth(accessTokens));
  router.use('*', resolveTenant(db));

  function actorOf(c: { get: (k: 'auth') => { actorId: string } | undefined }) {
    const auth = c.get('auth')!;
    const a: Actor = { actorType: ActorType.Admin, actorId: auth.actorId };
    return a;
  }

  router.get('/', async (c) => {
    const tenantId = activeSiteId(c.get('tenant')!.tenantId);
    const modelId = c.req.query('modelId');
    const status = c.req.query('status');
    // Pagination is optional: when page/pageSize are absent the service returns
    // every row (back-compat). When present we surface page/pageSize/total so a
    // client can render a pager. pageSize is clamped server-side.
    const pageRaw = Number(c.req.query('page'));
    const sizeRaw = Number(c.req.query('pageSize'));
    const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : undefined;
    const pageSize =
      Number.isFinite(sizeRaw) && sizeRaw > 0 ? sizeRaw : undefined;
    const { items, total } = await service.list(tenantId, {
      modelId,
      status,
      page,
      pageSize,
    });
    // Report the EFFECTIVE pageSize: the service clamps to <=100, so echoing the
    // raw request (e.g. 200) would mislead a client computing total pages. When
    // unpaginated, pageSize is the full count.
    const effectivePageSize =
      pageSize !== undefined ? Math.min(Math.max(pageSize, 1), 100) : total;
    return c.json(
      apiSuccess({
        items: items.map(serializeEntry),
        total,
        page: page ?? 1,
        pageSize: effectivePageSize,
      }),
    );
  });

  // Trash: list soft-deleted entries so an admin can review and recover them.
  // Gated on PublishContent — restoring is a content-authority action and the
  // human safety net for the (agent-issuable) delete. Registered before the
  // `/:id` route so "trash" isn't captured as an entry id.
  router.get(
    '/trash',
    requirePermission(AdminPermission.PublishContent),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const items = await service.listDeleted(tenantId);
      return c.json(apiSuccess({ items: items.map(serializeEntry) }));
    },
  );

  router.get('/:id', async (c) => {
    const tenantId = activeSiteId(c.get('tenant')!.tenantId);
    const entry = await service.getById(tenantId, c.req.param('id'));
    if (!entry) throw new NotFoundError('Content entry not found');
    const [cats, tagList] = await Promise.all([
      getEntryCategories(db, entry.id),
      getEntryTags(db, entry.id),
    ]);
    return c.json(
      apiSuccess({
        ...serializeEntry(entry),
        categories: cats.map((x) => ({ id: x.id, name: x.name, slug: x.slug })),
        tags: tagList.map((x) => ({ id: x.id, name: x.name, slug: x.slug })),
      }),
    );
  });

  // Replace an entry's category + tag associations. Requires manage_taxonomy.
  router.put(
    '/:id/taxonomy',
    requirePermission(AdminPermission.ManageTaxonomy),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const id = c.req.param('id');
      const body = (await c.req.json().catch(() => ({}))) as {
        categoryIds?: unknown;
        tagIds?: unknown;
      };
      const categoryIds = Array.isArray(body.categoryIds)
        ? body.categoryIds.filter((x): x is string => typeof x === 'string')
        : [];
      const tagIds = Array.isArray(body.tagIds)
        ? body.tagIds.filter((x): x is string => typeof x === 'string')
        : [];
      await setEntryCategories(db, tenantId, id, categoryIds);
      await setEntryTags(db, tenantId, id, tagIds);
      const [cats, tagList] = await Promise.all([
        getEntryCategories(db, id),
        getEntryTags(db, id),
      ]);
      return c.json(
        apiSuccess({
          categories: cats.map((x) => ({
            id: x.id,
            name: x.name,
            slug: x.slug,
          })),
          tags: tagList.map((x) => ({ id: x.id, name: x.name, slug: x.slug })),
        }),
      );
    },
  );

  router.get('/:id/versions', async (c) => {
    const tenantId = activeSiteId(c.get('tenant')!.tenantId);
    // Confirm the entry belongs to the tenant before exposing its history.
    const entry = await service.getById(tenantId, c.req.param('id'));
    if (!entry) throw new NotFoundError('Content entry not found');
    const list = await versions.listByEntry(entry.id);
    return c.json(apiSuccess({ items: list.map(serializeVersion) }));
  });

  router.post(
    '/',
    requirePermission(AdminPermission.CreateContent),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const body = (await c.req.json().catch(() => ({}))) as CreateBody;
      const entry = await service.createDraft({
        tenantId,
        modelId: typeof body.modelId === 'string' ? body.modelId : '',
        title: typeof body.title === 'string' ? body.title : '',
        slug: typeof body.slug === 'string' ? body.slug : '',
        locale: typeof body.locale === 'string' ? body.locale : undefined,
        data:
          typeof body.data === 'object' && body.data !== null
            ? (body.data as Record<string, unknown>)
            : {},
        accessLevel:
          typeof body.accessLevel === 'string' ? body.accessLevel : undefined,
        actor: actorOf(c),
      });
      return c.json(apiSuccess(serializeEntry(entry)), 201);
    },
  );

  router.patch(
    '/:id',
    requirePermission(AdminPermission.EditContent),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const body = (await c.req.json().catch(() => ({}))) as UpdateBody;
      const entry = await service.updateDraft({
        tenantId,
        entryId: c.req.param('id'),
        title: typeof body.title === 'string' ? body.title : undefined,
        slug: typeof body.slug === 'string' ? body.slug : undefined,
        data:
          typeof body.data === 'object' && body.data !== null
            ? (body.data as Record<string, unknown>)
            : undefined,
        accessLevel:
          typeof body.accessLevel === 'string' ? body.accessLevel : undefined,
        actor: actorOf(c),
      });
      return c.json(apiSuccess(serializeEntry(entry)));
    },
  );

  router.post(
    '/:id/submit',
    requirePermission(AdminPermission.SubmitReview),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const entry = await service.submitForReview(
        tenantId,
        c.req.param('id'),
        actorOf(c),
      );
      return c.json(apiSuccess(serializeEntry(entry)));
    },
  );

  router.post(
    '/:id/publish',
    requirePermission(AdminPermission.PublishContent),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const entry = await service.publish(
        tenantId,
        c.req.param('id'),
        actorOf(c),
      );
      return c.json(apiSuccess(serializeEntry(entry)));
    },
  );

  // Schedule a draft to auto-publish at a future time. Same gate as publish.
  router.post(
    '/:id/schedule',
    requirePermission(AdminPermission.PublishContent),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const body = (await c.req.json().catch(() => ({}))) as {
        scheduledAt?: unknown;
      };
      const raw =
        typeof body.scheduledAt === 'string' ? body.scheduledAt : '';
      const when = new Date(raw);
      if (!raw || Number.isNaN(when.getTime())) {
        throw new ValidationError('A valid scheduledAt is required', {
          scheduledAt: ['invalid'],
        });
      }
      const entry = await service.schedulePublish(
        tenantId,
        c.req.param('id'),
        when,
        actorOf(c),
      );
      return c.json(apiSuccess(serializeEntry(entry)));
    },
  );

  // Cancel a pending scheduled publish.
  router.post(
    '/:id/cancel-schedule',
    requirePermission(AdminPermission.PublishContent),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const entry = await service.cancelSchedule(
        tenantId,
        c.req.param('id'),
        actorOf(c),
      );
      return c.json(apiSuccess(serializeEntry(entry)));
    },
  );

  // Restore a soft-deleted entry (undo a delete). Admin-only by design: an
  // agent can delete but not silently un-delete its own action.
  router.post(
    '/:id/restore',
    requirePermission(AdminPermission.PublishContent),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const entry = await service.restoreEntry(
        tenantId,
        c.req.param('id'),
        actorOf(c),
      );
      return c.json(apiSuccess(serializeEntry(entry)));
    },
  );

  return router;
}
