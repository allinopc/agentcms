/**
 * Public order routes (Phase 4, M21, design document section 5).
 *
 * Mounted at `/api/public/orders`. Every route requires a logged-in frontend
 * user (require-frontend-auth, live-status). A site user creates an order for a
 * membership plan (price is snapshotted from the plan, never trusted from the
 * client) and then initiates payment. v1 ships the manual channel: payment is
 * created pending and confirmed by an admin out of band.
 *
 * - POST /            — create a membership-plan order { planId }
 * - POST /:id/pay     — initiate payment { platform } → pending intent
 *
 * Note: public purchase of `paid_content` is deferred — content entries carry
 * no price column yet. The paid-content entitlement mechanism (a paid order
 * unlocks `paid` content) is fully wired and exercised via admin/manual orders.
 */

import { Hono } from 'hono';
import {
  apiSuccess,
  ProductType,
  PaymentMethod,
  PaymentPlatform,
} from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import { UnauthorizedError, ValidationError } from '../../errors/app-error.js';
import { requireFrontendAuth } from '../../middleware/require-frontend-auth.js';
import { getMembershipPlanById } from '../../membership/membership-plan-service.js';
import type { Order, Payment } from '../../db/schema/index.js';

function ctx(c: { get: (k: 'frontendUser') => unknown }): {
  userId: string;
  tenantId: string;
} {
  const user = c.get('frontendUser') as {
    userId: string;
    tenantId: string;
  } | null;
  if (!user) throw new UnauthorizedError('Not authenticated');
  return user;
}

const VALID_PLATFORMS = new Set<string>(Object.values(PaymentPlatform));

function serializeOrder(o: Order) {
  return {
    id: o.id,
    orderNo: o.orderNo,
    productType: o.productType,
    productId: o.productId,
    productName: o.productName,
    amountCents: o.amountCents,
    currency: o.currency,
    status: o.status,
    createdAt: o.createdAt.toISOString(),
  };
}

function serializePayment(p: Payment) {
  return {
    id: p.id,
    platform: p.platform,
    status: p.status,
    amountCents: p.amountCents,
    currency: p.currency,
  };
}

export function createPublicOrderRoutes(services: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db, accessTokens } = services;

  router.use('*', requireFrontendAuth(accessTokens, db));

  // Create a membership-plan order. The price is taken from the plan, not the
  // request, so a client cannot set its own amount.
  router.post('/', async (c) => {
    const { userId, tenantId } = ctx(c);
    const body = (await c.req.json().catch(() => ({}))) as { planId?: unknown };
    const planId = typeof body.planId === 'string' ? body.planId : '';
    if (!planId) {
      throw new ValidationError('Invalid order payload', {
        planId: ['required'],
      });
    }
    const plan = await getMembershipPlanById(db, tenantId, planId);
    if (!plan || !plan.enabled) {
      throw new ValidationError('Invalid order payload', {
        planId: ['invalid'],
      });
    }
    const order = await services.orders.create({
      tenantId,
      userId,
      productType: ProductType.MembershipPlan,
      productId: plan.id,
      productName: plan.name,
      amountCents: plan.priceCents,
      paymentMethod: PaymentMethod.Manual,
    });
    return c.json(apiSuccess(serializeOrder(order)), 201);
  });

  // Initiate payment for an order owned by this user.
  router.post('/:id/pay', async (c) => {
    const { userId, tenantId } = ctx(c);
    const id = c.req.param('id');
    const order = await services.orders.getById(tenantId, id);
    // Hide other users' orders behind the same 400 as an unknown order.
    if (!order || order.userId !== userId) {
      throw new ValidationError('Invalid order', { orderId: ['invalid'] });
    }
    const body = (await c.req.json().catch(() => ({}))) as {
      platform?: unknown;
    };
    const platform =
      typeof body.platform === 'string' ? body.platform : PaymentPlatform.Manual;
    if (!VALID_PLATFORMS.has(platform)) {
      throw new ValidationError('Invalid payment platform', {
        platform: ['invalid'],
      });
    }
    const { payment, redirectUrl } = await services.payments.initiate({
      tenantId,
      orderId: order.id,
      platform,
    });
    return c.json(
      apiSuccess({ payment: serializePayment(payment), redirectUrl }),
    );
  });

  return router;
}
