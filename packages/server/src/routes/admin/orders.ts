/**
 * Admin order management routes (Phase 4, M21, design document section 9.3).
 *
 * Mounted at `/api/admin/orders`. Every route runs requireAdminAuth +
 * resolveTenant; orders are always scoped to the active site (a cross-tenant id
 * returns 404). Reads are gated by manage_orders; manual payment confirmation
 * is additionally a payment action (manage_payments).
 *
 * - GET  /            — list orders (?status ?userId)
 * - GET  /:id         — order detail incl. payment records (404 cross-tenant)
 * - POST /:id/confirm — manual payment confirmation → paid + entitlement grant
 * - POST /:id/close   — close a pending/failed order
 * - POST /:id/remark  — set the admin remark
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
import { listPaymentsByOrder } from '../../payment/payment-service.js';
import { createOperationLogService } from '../../operation-logs/operation-log-service.js';
import type { Order, Payment } from '../../db/schema/index.js';

function activeSiteId(tenantId: string | null): string {
  if (!tenantId) throw new UnauthorizedError('No active site context');
  return tenantId;
}

function serializeOrder(o: Order) {
  return {
    id: o.id,
    orderNo: o.orderNo,
    userId: o.userId,
    productType: o.productType,
    productId: o.productId,
    productName: o.productName,
    amountCents: o.amountCents,
    currency: o.currency,
    paymentMethod: o.paymentMethod,
    status: o.status,
    remark: o.remark,
    paidAt: o.paidAt ? o.paidAt.toISOString() : null,
    closedAt: o.closedAt ? o.closedAt.toISOString() : null,
    createdAt: o.createdAt.toISOString(),
  };
}

function serializePayment(p: Payment) {
  return {
    id: p.id,
    platform: p.platform,
    platformTxnId: p.platformTxnId,
    amountCents: p.amountCents,
    currency: p.currency,
    status: p.status,
    paidAt: p.paidAt ? p.paidAt.toISOString() : null,
    createdAt: p.createdAt.toISOString(),
  };
}

export function createOrderRoutes(services: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db } = services;
  const opLog = createOperationLogService(db);

  router.use('*', requireAdminAuth(services.accessTokens));
  router.use('*', resolveTenant(db));

  router.get(
    '/',
    requirePermission(AdminPermission.ManageOrders),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const items = await services.orders.list(tenantId, {
        status: c.req.query('status') || undefined,
        userId: c.req.query('userId') || undefined,
      });
      return c.json(apiSuccess({ items: items.map(serializeOrder) }));
    },
  );

  router.get(
    '/:id',
    requirePermission(AdminPermission.ManageOrders),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const order = await services.orders.getById(tenantId, c.req.param('id'));
      if (!order) throw new NotFoundError('Order not found');
      const pays = await listPaymentsByOrder(db, tenantId, order.id);
      return c.json(
        apiSuccess({
          ...serializeOrder(order),
          payments: pays.map(serializePayment),
        }),
      );
    },
  );

  // Manual payment confirmation is a payment action.
  router.post(
    '/:id/confirm',
    requirePermission(AdminPermission.ManagePayments),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const id = c.req.param('id');
      const body = (await c.req.json().catch(() => ({}))) as {
        platformTxnId?: unknown;
      };
      const platformTxnId =
        typeof body.platformTxnId === 'string' ? body.platformTxnId : undefined;
      const order = await services.payments.confirmManual({
        tenantId,
        orderId: id,
        platformTxnId,
      });
      await opLog.record({
        tenantId,
        actorType: ActorType.Admin,
        actorId: c.get('auth')?.actorId ?? null,
        action: 'order.confirm',
        resourceType: 'order',
        resourceId: id,
        result: 'success',
      });
      return c.json(apiSuccess(serializeOrder(order)));
    },
  );

  router.post(
    '/:id/close',
    requirePermission(AdminPermission.ManageOrders),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const id = c.req.param('id');
      const order = await services.orders.close(tenantId, id);
      await opLog.record({
        tenantId,
        actorType: ActorType.Admin,
        actorId: c.get('auth')?.actorId ?? null,
        action: 'order.close',
        resourceType: 'order',
        resourceId: id,
        result: 'success',
      });
      return c.json(apiSuccess(serializeOrder(order)));
    },
  );

  router.post(
    '/:id/remark',
    requirePermission(AdminPermission.ManageOrders),
    async (c) => {
      const tenantId = activeSiteId(c.get('tenant')!.tenantId);
      const id = c.req.param('id');
      const body = (await c.req.json().catch(() => ({}))) as {
        remark?: unknown;
      };
      if (typeof body.remark !== 'string') {
        throw new ValidationError('Invalid remark payload', {
          remark: ['required'],
        });
      }
      const order = await services.orders.setRemark(tenantId, id, body.remark);
      return c.json(apiSuccess(serializeOrder(order)));
    },
  );

  return router;
}
