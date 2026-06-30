/**
 * MCP tool definitions (Phase 6).
 *
 * Builds an McpServer exposing ONLY the Agent allow-listed actions, scoped to a
 * single tenant resolved from the API key (the caller passes tenantId + the
 * key's granted scope). Each tool maps 1:1 to a service the Agent REST routes
 * already use, so the security boundary is identical: read content, author
 * drafts (create/edit), submit for review, read versions, upload media, and —
 * when the key's scope explicitly grants them (owner decision, see
 * `AgentAllowedAction` in @agentcms/shared) — publish and delete content.
 * There is deliberately NO user/member/order/payment tool.
 *
 * A tool whose action is not in the key's scope is not registered, so the
 * client never sees it — scope enforcement happens at registration time, the
 * same allow-list the REST layer checks per route. publish/delete therefore
 * only exist for a key that was deliberately issued with those scopes.
 */

import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  AgentAllowedAction,
  ActorType,
  isAgentAllowedAction,
} from '@agentcms/shared';
import type { Services } from '../services.js';
import { AppError } from '../errors/app-error.js';
import { createContentEntryService } from '../content-entries/content-entry-service.js';
import { createContentVersionService } from '../content-versions/content-version-service.js';
import type { ContentEntry, ContentVersion } from '../db/schema/index.js';

export interface McpContext {
  tenantId: string;
  /** The API key id, recorded as the actor on writes. */
  actorId: string;
  /** Actions granted to the key (the allow-list subset it may use). */
  scope: readonly string[];
}

function serializeEntry(e: ContentEntry) {
  return {
    id: e.id,
    modelId: e.modelId,
    title: e.title,
    slug: e.slug,
    locale: e.locale,
    data: e.data,
    status: e.status,
    reviewStatus: e.reviewStatus,
    updatedAt: e.updatedAt,
  };
}

function serializeVersion(v: ContentVersion) {
  return {
    id: v.id,
    entryId: v.entryId,
    action: v.action,
    actorType: v.actorType,
    createdAt: v.createdAt,
  };
}

/** Wraps a JSON payload in the MCP text-content result shape. */
function json(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
}

/**
 * Runs a tool body, catching any throw so raw internals never leak to the MCP
 * client. Without this, a service throw (e.g. a non-UUID id hitting a uuid
 * column → Postgres 22P02) is serialized by the SDK into the tool result with
 * the full SQL + table schema. Known bad-input casts map to not_found, anything
 * else to a generic internal_error, logging the real cause server-side. Mirrors
 * the HTTP error-handler, which the MCP transport bypasses.
 */
async function safeRun(
  log: (err: unknown) => void,
  body: () => Promise<ReturnType<typeof json>>,
): Promise<ReturnType<typeof json>> {
  try {
    return await body();
  } catch (err) {
    const code = (err as { code?: unknown })?.code;
    const causeCode = (err as { cause?: { code?: unknown } })?.cause?.code;
    log(err);
    // Malformed-uuid cast (22P02) and a genuine NotFound both mean "no such
    // resource" to an MCP client — surface a clean not_found, not a 500-ish
    // internal_error. Other AppErrors carry a safe code/message already.
    if (code === '22P02' || causeCode === '22P02') {
      return json({ error: 'not_found' });
    }
    if (err instanceof AppError) {
      return json({ error: err.code });
    }
    return json({ error: 'internal_error' });
  }
}

/**
 * Builds a per-request MCP server bound to one tenant + scope. Stateless: the
 * caller constructs a fresh server (and transport) per request, so tenant
 * context never leaks between requests.
 */
export function buildMcpServer(services: Services, ctx: McpContext): McpServer {
  const server = new McpServer({ name: 'agentcms', version: '1.0.0' });
  const entries = createContentEntryService(services.db);
  const versions = createContentVersionService(services.db);
  const actor = { actorType: ActorType.Agent, actorId: ctx.actorId };
  // No request logger is threaded into the per-request MCP server; a failed tool
  // call logs to stderr (captured by the process logger) and returns a safe
  // payload. Kept minimal — the security goal is "don't leak", not rich tracing.
  const log = (err: unknown) =>
    console.error('[mcp] tool error', {
      tenantId: ctx.tenantId,
      actorId: ctx.actorId,
      message: err instanceof Error ? err.message : String(err),
    });

  // Only register a tool when the key's scope grants it. Defense in depth: the
  // scope is also validated as a subset of the allow-list at key creation.
  const can = (action: string): boolean =>
    isAgentAllowedAction(action) && ctx.scope.includes(action);

  if (can(AgentAllowedAction.ReadContent)) {
    server.registerTool(
      'read_content',
      {
        description: 'List content entries or read one by id for this site.',
        inputSchema: {
          id: z.string().optional(),
          modelId: z.string().optional(),
          status: z.string().optional(),
        },
      },
      async ({ id, modelId, status }) =>
        safeRun(log, async () => {
          if (id) {
            const entry = await entries.getById(ctx.tenantId, id);
            if (!entry) return json({ error: 'not_found' });
            return json(serializeEntry(entry));
          }
          const { items } = await entries.list(ctx.tenantId, {
            modelId,
            status,
          });
          return json({ items: items.map(serializeEntry) });
        }),
    );
  }

  if (can(AgentAllowedAction.CreateDraft)) {
    server.registerTool(
      'create_draft',
      {
        description:
          'Create a draft content entry. Status is always draft; cannot publish.',
        inputSchema: {
          modelId: z.string(),
          title: z.string(),
          slug: z.string(),
          locale: z.string().optional(),
          data: z.record(z.string(), z.unknown()).optional(),
        },
      },
      async ({ modelId, title, slug, locale, data }) =>
        safeRun(log, async () => {
          const entry = await entries.createDraft({
            tenantId: ctx.tenantId,
            modelId,
            title,
            slug,
            locale,
            data: data ?? {},
            actor,
          });
          return json(serializeEntry(entry));
        }),
    );
  }

  if (can(AgentAllowedAction.EditDraft)) {
    server.registerTool(
      'edit_draft',
      {
        description: 'Edit an existing draft or rejected entry.',
        inputSchema: {
          id: z.string(),
          title: z.string().optional(),
          slug: z.string().optional(),
          data: z.record(z.string(), z.unknown()).optional(),
        },
      },
      async ({ id, title, slug, data }) =>
        safeRun(log, async () => {
          const entry = await entries.updateDraft({
            tenantId: ctx.tenantId,
            entryId: id,
            title,
            slug,
            data,
            actor,
          });
          return json(serializeEntry(entry));
        }),
    );
  }

  if (can(AgentAllowedAction.SubmitReview)) {
    server.registerTool(
      'submit_review',
      {
        description: 'Submit a draft for human review. Cannot publish.',
        inputSchema: { id: z.string() },
      },
      async ({ id }) =>
        safeRun(log, async () => {
          const entry = await entries.submitForReview(ctx.tenantId, id, actor);
          return json(serializeEntry(entry));
        }),
    );
  }

  if (can(AgentAllowedAction.ReadVersions)) {
    server.registerTool(
      'read_versions',
      {
        description: 'List version history for a content entry.',
        inputSchema: { id: z.string() },
      },
      async ({ id }) =>
        safeRun(log, async () => {
          const entry = await entries.getById(ctx.tenantId, id);
          if (!entry) return json({ error: 'not_found' });
          const history = await versions.listByEntry(entry.id);
          return json({ items: history.map(serializeVersion) });
        }),
    );
  }

  if (can(AgentAllowedAction.Publish)) {
    server.registerTool(
      'publish',
      {
        description: 'Publish a content entry, making it publicly visible.',
        inputSchema: { id: z.string() },
      },
      async ({ id }) =>
        safeRun(log, async () => {
          const entry = await entries.publish(ctx.tenantId, id, actor);
          return json(serializeEntry(entry));
        }),
    );
  }

  if (can(AgentAllowedAction.DeleteContent)) {
    server.registerTool(
      'delete_content',
      {
        description:
          'Soft-delete a content entry (tombstoned; version history is kept and the entry can be restored by an admin).',
        inputSchema: { id: z.string() },
      },
      async ({ id }) =>
        safeRun(log, async () => {
          await entries.deleteEntry(ctx.tenantId, id, actor);
          return json({ id, deleted: true });
        }),
    );
  }

  if (can(AgentAllowedAction.UploadMedia)) {
    server.registerTool(
      'upload_media',
      {
        description:
          'Upload a media file (base64-encoded bytes) and return its URL.',
        inputSchema: {
          filename: z.string(),
          mimeType: z.string(),
          dataBase64: z.string(),
        },
      },
      async ({ filename, mimeType, dataBase64 }) =>
        safeRun(log, async () => {
          const asset = await services.media.upload({
            tenantId: ctx.tenantId,
            filename,
            mimeType,
            body: Buffer.from(dataBase64, 'base64'),
            uploadedBy: { type: ActorType.Agent, id: ctx.actorId },
          });
          return json({
            id: asset.id,
            filename: asset.filename,
            url: asset.url,
            mimeType: asset.mimeType,
            sizeBytes: asset.sizeBytes,
          });
        }),
    );
  }

  return server;
}
