/**
 * MCP interface (Phase 6).
 *
 * Mounted at `/api/mcp`. Implements the MCP Streamable HTTP transport over Hono
 * using the SDK's Web Standard transport (it speaks fetch Request/Response, the
 * same primitives Hono uses). Authentication reuses the Agent API-key
 * middleware, so an MCP client authenticates exactly like the Agent REST API
 * (API key → tenant + scope). The exposed tools are the Agent allow-list only,
 * scoped per key; user/member/order/payment are never registered, and
 * publish/delete are registered only when the key's scope explicitly grants
 * them.
 *
 * Stateless: a fresh McpServer + transport is built per request and bound to the
 * request's tenant + scope, so tenant context never leaks between requests.
 *
 * `MCP_STATUS` is retained for callers that probe whether MCP is implemented.
 */

import { Hono } from 'hono';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { createApiKeyService } from '../../agent-auth/api-key-service.js';
import { requireAgentKey } from '../../middleware/require-agent-key.js';
import { buildMcpServer } from '../../mcp/mcp-server.js';

/** Marks the MCP interface as implemented (Phase 6). */
export const MCP_STATUS = 'implemented' as const;

export function createMcpRoutes(services: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const keyService = createApiKeyService({
    db: services.db,
    salt: services.config.apiKeySalt,
  });

  // Every MCP request authenticates with an Agent API key (sets auth + tenant).
  router.use('*', requireAgentKey(keyService));

  router.all('/', async (c) => {
    const auth = c.get('auth')!;
    const tenant = c.get('tenant')!;
    if (!tenant.tenantId) {
      return c.json({ error: 'no_tenant' }, 401);
    }

    // Stateless: build a per-request server + transport scoped to this key.
    const server = buildMcpServer(services, {
      tenantId: tenant.tenantId,
      actorId: auth.actorId,
      scope: auth.permissions,
    });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    const response = await transport.handleRequest(c.req.raw);
    // Release per-request resources once the response is produced.
    void Promise.resolve().then(() => {
      void transport.close();
      void server.close();
    });
    return response;
  });

  return router;
}
