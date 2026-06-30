/**
 * Agent content routes — read + draft authoring (Milestone 10).
 *
 * Mounted under `/api/agent/content`. Every route requires a valid API key
 * (added by the caller) and is bounded by the key's scope, enforced per route
 * via `requirePermission` against the Agent scope vocabulary
 * (`AgentAllowedAction`). All access is scoped to the key's tenant.
 *
 * Agents can read content/versions and author drafts (create / edit / submit
 * for review). With the owner-enabled Publish / DeleteContent scopes they can
 * also publish and delete directly (bypassing human review); a key only gets
 * what its scope grants. Status is forced to `draft` on create; a
 * `status`/`reviewStatus` supplied in the body is ignored.
 *
 * - GET  /                          — list entries (read_content; ?modelId ?status)
 * - GET  /:id                       — entry detail + version summary (read_content)
 * - POST /                          — create a draft (create_draft)
 * - PATCH /:id                      — edit a draft (edit_draft)
 * - POST /:id/submit                — submit for review (submit_review)
 * - POST /:id/publish               — publish (publish)
 * - DELETE /:id                     — delete an entry (delete_content)
 * - GET  /:id/versions              — version list (read_versions)
 * - GET  /:id/versions/:versionId   — single version snapshot (read_versions)
 */

import { Hono } from 'hono';
import { apiSuccess, AgentAllowedAction, ActorType } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { NotFoundError, UnauthorizedError } from '../../errors/app-error.js';
import { requireAgentKey } from '../../middleware/require-agent-key.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { createApiKeyService } from '../../agent-auth/api-key-service.js';
import {
  createContentEntryService,
  type Actor,
} from '../../content-entries/content-entry-service.js';
import { createContentVersionService } from '../../content-versions/content-version-service.js';
import type { ContentEntry, ContentVersion } from '../../db/schema/index.js';

interface CreateBody {
  modelId?: unknown;
  title?: unknown;
  slug?: unknown;
  locale?: unknown;
  data?: unknown;
}

interface UpdateBody {
  title?: unknown;
  slug?: unknown;
  data?: unknown;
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

/** Version summary for entry detail (no full snapshot payload). */
function summarizeVersion(v: ContentVersion) {
  return {
    id: v.id,
    action: v.action,
    actorType: v.actorType,
    createdAt: v.createdAt,
  };
}

/** The key middleware sets a tenant context; agents always carry one. */
function tenantOf(c: {
  get: (k: 'tenant') => { tenantId: string | null } | undefined;
}): string {
  const tenantId = c.get('tenant')?.tenantId;
  if (!tenantId) throw new UnauthorizedError('No tenant context');
  return tenantId;
}

export function createAgentContentRoutes(
  services: Services,
): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db } = services;
  const keyService = createApiKeyService({
    db,
    salt: services.config.apiKeySalt,
  });
  const service = createContentEntryService(db);
  const versions = createContentVersionService(db);

  // Authenticate every content route with an API key.
  router.use('*', requireAgentKey(keyService));

  function actorOf(c: {
    get: (k: 'auth') => { actorId: string } | undefined;
  }): Actor {
    const auth = c.get('auth')!;
    return { actorType: ActorType.Agent, actorId: auth.actorId };
  }

  // --- Reads -------------------------------------------------------------

  router.get(
    '/',
    requirePermission(AgentAllowedAction.ReadContent),
    async (c) => {
      const tenantId = tenantOf(c);
      const { items } = await service.list(tenantId, {
        modelId: c.req.query('modelId'),
        status: c.req.query('status'),
      });
      return c.json(apiSuccess({ items: items.map(serializeEntry) }));
    },
  );

  router.get(
    '/:id',
    requirePermission(AgentAllowedAction.ReadContent),
    async (c) => {
      const tenantId = tenantOf(c);
      const entry = await service.getById(tenantId, c.req.param('id'));
      if (!entry) throw new NotFoundError('Content entry not found');
      const history = await versions.listByEntry(entry.id);
      return c.json(
        apiSuccess({
          ...serializeEntry(entry),
          versions: history.map(summarizeVersion),
        }),
      );
    },
  );

  // --- Draft authoring ---------------------------------------------------

  router.post(
    '/',
    requirePermission(AgentAllowedAction.CreateDraft),
    async (c) => {
      const tenantId = tenantOf(c);
      const body = (await c.req.json().catch(() => ({}))) as CreateBody;
      // The service always creates status=draft; any status/reviewStatus in the
      // body is structurally ignored (not part of CreateDraftInput).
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
        actor: actorOf(c),
      });
      return c.json(apiSuccess(serializeEntry(entry)), 201);
    },
  );

  router.patch(
    '/:id',
    requirePermission(AgentAllowedAction.EditDraft),
    async (c) => {
      const tenantId = tenantOf(c);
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
        actor: actorOf(c),
      });
      return c.json(apiSuccess(serializeEntry(entry)));
    },
  );

  router.post(
    '/:id/submit',
    requirePermission(AgentAllowedAction.SubmitReview),
    async (c) => {
      const tenantId = tenantOf(c);
      const entry = await service.submitForReview(
        tenantId,
        c.req.param('id'),
        actorOf(c),
      );
      return c.json(apiSuccess(serializeEntry(entry)));
    },
  );

  // --- Publish / delete (owner-enabled; see AgentAllowedAction note) ------

  router.post(
    '/:id/publish',
    requirePermission(AgentAllowedAction.Publish),
    async (c) => {
      const tenantId = tenantOf(c);
      const entry = await service.publish(
        tenantId,
        c.req.param('id'),
        actorOf(c),
      );
      return c.json(apiSuccess(serializeEntry(entry)));
    },
  );

  router.delete(
    '/:id',
    requirePermission(AgentAllowedAction.DeleteContent),
    async (c) => {
      const tenantId = tenantOf(c);
      await service.deleteEntry(tenantId, c.req.param('id'), actorOf(c));
      return c.json(apiSuccess({ id: c.req.param('id'), deleted: true }));
    },
  );

  // --- Versions ----------------------------------------------------------

  router.get(
    '/:id/versions',
    requirePermission(AgentAllowedAction.ReadVersions),
    async (c) => {
      const tenantId = tenantOf(c);
      // Confirm the entry belongs to the tenant before exposing its history.
      const entry = await service.getById(tenantId, c.req.param('id'));
      if (!entry) throw new NotFoundError('Content entry not found');
      const history = await versions.listByEntry(entry.id);
      return c.json(apiSuccess({ items: history.map(serializeVersion) }));
    },
  );

  router.get(
    '/:id/versions/:versionId',
    requirePermission(AgentAllowedAction.ReadVersions),
    async (c) => {
      const tenantId = tenantOf(c);
      const version = await versions.getById(
        tenantId,
        c.req.param('versionId'),
      );
      // Scope to both the tenant and the addressed entry.
      if (!version || version.entryId !== c.req.param('id')) {
        throw new NotFoundError('Content version not found');
      }
      return c.json(apiSuccess(serializeVersion(version)));
    },
  );

  return router;
}
