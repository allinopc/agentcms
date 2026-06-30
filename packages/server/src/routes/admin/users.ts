/**
 * Admin frontend-user management routes (Phase 2, M15).
 *
 * Mounted at `/api/admin/users`. Lets operators list, inspect, and
 * enable/disable the end users of the active site. All routes run
 * requireAdminAuth + resolveTenant and are gated by manage_users. Every
 * response is scoped to the active site; cross-tenant ids resolve to 404.
 *
 * - GET  /            — list users (?status ?q ?page ?pageSize)
 * - GET  /:id         — user detail incl. membership records (404 cross-tenant)
 * - POST /:id/disable — set status=disabled
 * - POST /:id/enable  — set status=active
 * - POST /:id/memberships          — grant a plan (manage_membership)
 * - POST /:id/memberships/:mid/cancel — cancel a membership (manage_membership)
 */

import { Hono } from 'hono';
import type { Context } from 'hono';
import {
  apiSuccess,
  AdminPermission,
  ActorType,
  UserStatus,
} from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import {
  UnauthorizedError,
  NotFoundError,
  ValidationError,
} from '../../errors/app-error.js';
import { requireAdminAuth } from '../../middleware/require-admin-auth.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { resolveTenant } from '../../middleware/resolve-tenant.js';
import {
  listFrontendUsers,
  getFrontendUserById,
  setFrontendUserStatus,
} from '../../frontend-users/frontend-user-service.js';
import { createOperationLogService } from '../../operation-logs/operation-log-service.js';
import type { FrontendUser, Membership } from '../../db/schema/index.js';

function activeSiteId(tenantId: string | null): string {
  if (!tenantId) throw new UnauthorizedError('No active site context');
  return tenantId;
}

/** Public-safe serialization — never exposes the password hash. */
function serialize(u: FrontendUser) {
  return {
    id: u.id,
    email: u.email,
    phone: u.phone,
    username: u.username,
    nickname: u.nickname,
    avatar: u.avatar,
    status: u.status,
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
  };
}

function intParam(v: string | undefined): number | undefined {
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/** Serializes a membership record for the admin detail view. */
function serializeMembership(m: Membership) {
  return {
    id: m.id,
    planId: m.planId,
    startAt: m.startAt.toISOString(),
    endAt: m.endAt ? m.endAt.toISOString() : null,
    cancelledAt: m.cancelledAt ? m.cancelledAt.toISOString() : null,
    createdAt: m.createdAt.toISOString(),
  };
}

export function createUserRoutes(services: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db } = services;
  const opLog = createOperationLogService(db);

  router.use('*', requireAdminAuth(services.accessTokens));
  router.use('*', resolveTenant(db));

  router.get('/', requirePermission(AdminPermission.ManageUsers), async (c) => {
    const tenantId = activeSiteId(c.get('tenant')!.tenantId);
    const result = await listFrontendUsers(db, tenantId, {
      status: c.req.query('status') || undefined,
      q: c.req.query('q') || undefined,
      page: intParam(c.req.query('page')),
      pageSize: intParam(c.req.query('pageSize')),
    });
    return c.json(
      apiSuccess({
        items: result.items.map(serialize),
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
      }),
    );
  });

  router.get(
    '/:id',
    requirePermission(AdminPermission.ManageUsers),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const user = await getFrontendUserById(db, tenantId, c.req.param('id'));
      if (!user) throw new NotFoundError('User not found');
      const records = await services.memberships.listForUser(tenantId, user.id);
      const status = await services.memberships.resolveStatus(
        tenantId,
        user.id,
      );
      return c.json(
        apiSuccess({
          ...serialize(user),
          membershipStatus: status,
          memberships: records.map(serializeMembership),
        }),
      );
    },
  );

  async function changeStatus(
    c: Context<AppBindings>,
    status: typeof UserStatus.Active | typeof UserStatus.Disabled,
    action: string,
  ) {
    const tenantId = activeSiteId(c.get('tenant')!.tenantId);
    const id = c.req.param('id') as string;
    const user = await setFrontendUserStatus(db, tenantId, id, status);
    await opLog.record({
      tenantId,
      actorType: ActorType.Admin,
      actorId: c.get('auth')?.actorId ?? null,
      action,
      resourceType: 'frontend_user',
      resourceId: id,
      result: 'success',
    });
    return c.json(apiSuccess(serialize(user)));
  }

  router.post(
    '/:id/disable',
    requirePermission(AdminPermission.ManageUsers),
    (c) => changeStatus(c, UserStatus.Disabled, 'user.disable'),
  );

  router.post(
    '/:id/enable',
    requirePermission(AdminPermission.ManageUsers),
    (c) => changeStatus(c, UserStatus.Active, 'user.enable'),
  );

  // Grant a membership plan to the user (manage_membership).
  router.post(
    '/:id/memberships',
    requirePermission(AdminPermission.ManageMembership),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const userId = c.req.param('id');
      // The user must exist within this site (404 otherwise — no cross-tenant).
      const user = await getFrontendUserById(db, tenantId, userId);
      if (!user) throw new NotFoundError('User not found');

      const body = (await c.req.json().catch(() => ({}))) as {
        planId?: unknown;
      };
      const planId = typeof body.planId === 'string' ? body.planId : '';
      if (!planId) {
        throw new ValidationError('Invalid grant payload', {
          planId: ['required'],
        });
      }

      const membership = await services.memberships.grant({
        tenantId,
        userId,
        planId,
      });
      await opLog.record({
        tenantId,
        actorType: ActorType.Admin,
        actorId: c.get('auth')?.actorId ?? null,
        action: 'membership.grant',
        resourceType: 'membership',
        resourceId: membership.id,
        result: 'success',
      });
      return c.json(apiSuccess(serializeMembership(membership)));
    },
  );

  // Cancel one of the user's memberships (manage_membership).
  router.post(
    '/:id/memberships/:mid/cancel',
    requirePermission(AdminPermission.ManageMembership),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const membershipId = c.req.param('mid');
      const membership = await services.memberships.cancel({
        tenantId,
        userId: c.req.param('id'),
        membershipId,
      });
      await opLog.record({
        tenantId,
        actorType: ActorType.Admin,
        actorId: c.get('auth')?.actorId ?? null,
        action: 'membership.cancel',
        resourceType: 'membership',
        resourceId: membership.id,
        result: 'success',
      });
      return c.json(apiSuccess(serializeMembership(membership)));
    },
  );

  return router;
}
