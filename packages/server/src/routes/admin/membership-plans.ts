/**
 * Admin membership-plan management routes (Phase 3).
 *
 * Mounted at `/api/admin/membership-plans`. Every route runs requireAdminAuth +
 * resolveTenant and is gated by manage_membership; plans are always scoped to
 * the active site (a plan id from another tenant returns 404).
 *
 * - GET  /        — list plans for the active site
 * - GET  /:id     — plan detail (404 cross-tenant)
 * - POST /        — create a plan
 * - PATCH /:id    — update mutable fields (name/price/description/benefits/enabled)
 */

import { Hono } from 'hono';
import { apiSuccess, AdminPermission } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { NotFoundError, UnauthorizedError } from '../../errors/app-error.js';
import { requireAdminAuth } from '../../middleware/require-admin-auth.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { resolveTenant } from '../../middleware/resolve-tenant.js';
import {
  createMembershipPlan,
  listMembershipPlans,
  getMembershipPlanById,
  updateMembershipPlan,
  deleteMembershipPlan,
} from '../../membership/membership-plan-service.js';
import type { MembershipPlan } from '../../db/schema/index.js';

function activeSiteId(tenantId: string | null): string {
  if (!tenantId) throw new UnauthorizedError('No active site context');
  return tenantId;
}

function serialize(p: MembershipPlan) {
  return {
    id: p.id,
    tenantId: p.tenantId,
    name: p.name,
    slug: p.slug,
    type: p.type,
    priceCents: p.priceCents,
    description: p.description,
    benefits: p.benefits,
    enabled: p.enabled,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function optStr(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  return typeof v === 'string' ? v : undefined;
}

export function createMembershipPlanRoutes(
  services: Services,
): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db, accessTokens } = services;

  router.use('*', requireAdminAuth(accessTokens));
  router.use('*', resolveTenant(db));

  router.get(
    '/',
    requirePermission(AdminPermission.ManageMembership),
    async (c) => {
      const plans = await listMembershipPlans(
        db,
        activeSiteId(c.get('tenant')!.tenantId),
      );
      return c.json(apiSuccess({ items: plans.map(serialize) }));
    },
  );

  router.get(
    '/:id',
    requirePermission(AdminPermission.ManageMembership),
    async (c) => {
      const plan = await getMembershipPlanById(
        db,
        activeSiteId(c.get('tenant')!.tenantId),
        c.req.param('id'),
      );
      if (!plan) throw new NotFoundError('Membership plan not found');
      return c.json(apiSuccess(serialize(plan)));
    },
  );

  router.post(
    '/',
    requirePermission(AdminPermission.ManageMembership),
    async (c) => {
      const body = (await c.req.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const plan = await createMembershipPlan(db, {
        tenantId: activeSiteId(c.get('tenant')!.tenantId),
        name: str(body.name),
        slug: str(body.slug),
        type: str(body.type),
        priceCents:
          typeof body.priceCents === 'number' ? body.priceCents : undefined,
        description: optStr(body.description),
        benefits: optStr(body.benefits),
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      });
      return c.json(apiSuccess(serialize(plan)), 201);
    },
  );

  router.patch(
    '/:id',
    requirePermission(AdminPermission.ManageMembership),
    async (c) => {
      const body = (await c.req.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const plan = await updateMembershipPlan(
        db,
        activeSiteId(c.get('tenant')!.tenantId),
        c.req.param('id'),
        {
          name: typeof body.name === 'string' ? body.name : undefined,
          priceCents:
            typeof body.priceCents === 'number' ? body.priceCents : undefined,
          description: optStr(body.description),
          benefits: optStr(body.benefits),
          enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        },
      );
      if (!plan) throw new NotFoundError('Membership plan not found');
      return c.json(apiSuccess(serialize(plan)));
    },
  );

  router.delete(
    '/:id',
    requirePermission(AdminPermission.ManageMembership),
    async (c) => {
      const deleted = await deleteMembershipPlan(
        db,
        activeSiteId(c.get('tenant')!.tenantId),
        c.req.param('id'),
      );
      if (!deleted) throw new NotFoundError('Membership plan not found');
      return c.json(apiSuccess({ id: c.req.param('id'), deleted: true }));
    },
  );

  return router;
}
