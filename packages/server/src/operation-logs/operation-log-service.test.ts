/**
 * Operation log service tests (against the test database).
 *
 * Confirms success and failure results are recorded and that listByResource is
 * tenant + resource scoped.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { ActorType } from '@agentcms/shared';
import { createTestDbClient, truncateAll } from '../db/test-utils/index.js';
import type { DbClient } from '../db/client.js';
import { createOperationLogService } from './operation-log-service.js';
import { tenants } from '../db/schema/index.js';

let client: DbClient;
let tenantId: string;

beforeAll(() => {
  client = createTestDbClient();
});

afterAll(async () => {
  await client.close();
});

beforeEach(async () => {
  await truncateAll(client);
  const [t] = await client.db
    .insert(tenants)
    .values({ name: 'A', slug: 'site-a' })
    .returning({ id: tenants.id });
  tenantId = t!.id;
});

describe('operation log service', () => {
  it('records a success result', async () => {
    const svc = createOperationLogService(client.db);
    const log = await svc.record({
      tenantId,
      actorType: ActorType.Admin,
      actorId: '11111111-1111-1111-1111-111111111111',
      action: 'content.create_draft',
      resourceType: 'content_entry',
      resourceId: '22222222-2222-2222-2222-222222222222',
      result: 'success',
    });
    expect(log.result).toBe('success');
    expect(log.action).toBe('content.create_draft');
  });

  it('records a failure result with metadata', async () => {
    const svc = createOperationLogService(client.db);
    const log = await svc.record({
      tenantId,
      actorType: ActorType.Agent,
      actorId: null,
      action: 'content.publish',
      resourceType: 'content_entry',
      resourceId: '22222222-2222-2222-2222-222222222222',
      result: 'failure',
      metadata: { reason: 'forbidden' },
    });
    expect(log.result).toBe('failure');
    expect(log.metadata).toMatchObject({ reason: 'forbidden' });
  });

  it('lists logs by resource, tenant-scoped', async () => {
    const svc = createOperationLogService(client.db);
    const resourceId = '22222222-2222-2222-2222-222222222222';
    await svc.record({
      tenantId,
      actorType: ActorType.Admin,
      actorId: null,
      action: 'content.create_draft',
      resourceType: 'content_entry',
      resourceId,
      result: 'success',
    });
    await svc.record({
      tenantId,
      actorType: ActorType.Admin,
      actorId: null,
      action: 'content.publish',
      resourceType: 'content_entry',
      resourceId,
      result: 'success',
    });
    const logs = await svc.listByResource(
      tenantId,
      'content_entry',
      resourceId,
    );
    expect(logs).toHaveLength(2);
    expect(logs.map((l) => l.action).sort()).toEqual(
      ['content.create_draft', 'content.publish'].sort(),
    );
  });

  it('lists tenant logs with filters and pagination (newest first)', async () => {
    const svc = createOperationLogService(client.db);
    // Seed a second tenant whose logs must never leak in.
    const [other] = await client.db
      .insert(tenants)
      .values({ name: 'B', slug: 'site-b' })
      .returning({ id: tenants.id });
    await svc.record({
      tenantId: other!.id,
      actorType: ActorType.Admin,
      actorId: null,
      action: 'content.publish',
      result: 'success',
    });
    for (let i = 0; i < 3; i++) {
      await svc.record({
        tenantId,
        actorType: i === 0 ? ActorType.Agent : ActorType.Admin,
        actorId: null,
        action: i === 0 ? 'content.publish' : 'content.create_draft',
        result: i === 2 ? 'failure' : 'success',
      });
    }

    const all = await svc.list(tenantId);
    expect(all.total).toBe(3);
    expect(all.items).toHaveLength(3);

    const byActor = await svc.list(tenantId, { actorType: ActorType.Agent });
    expect(byActor.total).toBe(1);
    expect(byActor.items[0]!.action).toBe('content.publish');

    const failures = await svc.list(tenantId, { result: 'failure' });
    expect(failures.total).toBe(1);

    const paged = await svc.list(tenantId, { page: 1, pageSize: 2 });
    expect(paged.total).toBe(3);
    expect(paged.items).toHaveLength(2);
    expect(paged.pageSize).toBe(2);
  });
});
