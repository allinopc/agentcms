/**
 * MCP server integration tests (Phase 6).
 *
 * Drives buildMcpServer through an in-memory MCP Client (no HTTP plumbing) to
 * assert the security-critical behavior:
 *  - tools are registered only for actions in the key's scope;
 *  - forbidden actions (publish/delete/user/member/order/payment) never appear
 *    as tools regardless of scope;
 *  - tool calls are tenant-scoped (cannot read another tenant's content);
 *  - create_draft always produces a draft.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  AgentAllowedAction,
  AGENT_ALLOWED_ACTIONS,
  AGENT_FORBIDDEN_ACTIONS,
  ContentFieldType,
  ActorType,
} from '@agentcms/shared';
import { truncateAll } from '../db/test-utils/index.js';
import { seedDatabase } from '../db/seed/seed.js';
import { createTestHarness, type TestHarness } from '../test-support/harness.js';
import { createContentModel } from '../content-models/content-model-service.js';
import { createContentEntryService } from '../content-entries/content-entry-service.js';
import { tenants } from '../db/schema/index.js';
import { buildMcpServer, type McpContext } from './mcp-server.js';

let h: TestHarness;
let tenantId: string;
let modelId: string;

beforeAll(() => {
  h = createTestHarness();
});

afterAll(async () => {
  await h.close();
});

/** Connects an in-memory MCP client to a server built for the given context. */
async function connect(ctx: McpContext): Promise<Client> {
  const server = buildMcpServer(h.services, ctx);
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(clientTransport);
  return client;
}

/** Parses the JSON text payload from a tool result. */
function payload(result: { content: Array<{ type: string; text?: string }> }) {
  const text = result.content.find((c) => c.type === 'text')?.text ?? '{}';
  return JSON.parse(text);
}

const FULL_SCOPE = [...AGENT_ALLOWED_ACTIONS];
// actorId is recorded as author_id/actor_id (uuid columns); use real UUIDs.
const KEY_A = crypto.randomUUID();
const KEY_B = crypto.randomUUID();

beforeEach(async () => {
  await truncateAll(h.client);
  const seeded = await seedDatabase(h.client.db);
  tenantId = seeded.tenantId;
  const model = await createContentModel(h.client.db, {
    tenantId,
    name: 'Post',
    slug: 'post',
    fields: [
      {
        key: 'title',
        label: 'Title',
        type: ContentFieldType.Text,
        required: true,
      },
    ],
  });
  modelId = model.id;
});

describe('MCP server', () => {
  it('registers a tool for every allowed scope and nothing else', async () => {
    const client = await connect({
      tenantId,
      actorId: KEY_A,
      scope: FULL_SCOPE,
    });
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual(
      [
        'create_draft',
        'delete_content',
        'edit_draft',
        'publish',
        'read_content',
        'read_versions',
        'submit_review',
        'upload_media',
      ].sort(),
    );
    await client.close();
  });

  it('never exposes a forbidden action as a tool', async () => {
    // Even if a forbidden action somehow appeared in scope, no tool is built.
    const client = await connect({
      tenantId,
      actorId: KEY_A,
      scope: [...FULL_SCOPE, ...AGENT_FORBIDDEN_ACTIONS],
    });
    const { tools } = await client.listTools();
    const names = new Set(tools.map((t) => t.name));
    for (const forbidden of AGENT_FORBIDDEN_ACTIONS) {
      expect(names.has(forbidden)).toBe(false);
    }
    await client.close();
  });

  it('only registers the tools granted by a narrow scope', async () => {
    const client = await connect({
      tenantId,
      actorId: KEY_A,
      scope: [AgentAllowedAction.ReadContent],
    });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(['read_content']);
    await client.close();
  });

  it('create_draft produces a draft, readable via read_content', async () => {
    const client = await connect({
      tenantId,
      actorId: KEY_A,
      scope: FULL_SCOPE,
    });
    const created = payload(
      (await client.callTool({
        name: 'create_draft',
        arguments: {
          modelId,
          title: 'Hello',
          slug: 'hello',
          data: { title: 'Hello' },
        },
      })) as never,
    );
    expect(created.status).toBe('draft');

    const read = payload(
      (await client.callTool({
        name: 'read_content',
        arguments: { id: created.id },
      })) as never,
    );
    expect(read.id).toBe(created.id);
    await client.close();
  });

  it('cannot read another tenant content', async () => {
    // Create an entry in tenant A.
    const entries = createContentEntryService(h.client.db);
    const entry = await entries.createDraft({
      tenantId,
      modelId,
      title: 'A only',
      slug: 'a-only',
      data: { title: 'A only' },
      actor: { actorType: ActorType.Agent, actorId: null },
    });

    // A second tenant with an MCP client bound to it.
    const [other] = await h.client.db
      .insert(tenants)
      .values({ name: 'Other', slug: 'other' })
      .returning({ id: tenants.id });
    const client = await connect({
      tenantId: other!.id,
      actorId: KEY_B,
      scope: FULL_SCOPE,
    });

    const read = payload(
      (await client.callTool({
        name: 'read_content',
        arguments: { id: entry.id },
      })) as never,
    );
    expect(read.error).toBe('not_found');
    await client.close();
  });
});
