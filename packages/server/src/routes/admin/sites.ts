/**
 * Admin site (tenant) management routes.
 *
 * - GET  /        — list sites the current admin may access
 * - POST /        — create a site (requires manage_sites)
 * - POST /switch  — validate that a target site is accessible to the admin and
 *                   echo it back; the active site is selected per-request via
 *                   the `x-tenant-id` header (see resolve-tenant middleware).
 *
 * Listing is permission-light (any authenticated admin can see their own
 * accessible sites); creation requires `manage_sites`.
 */

import { Hono } from 'hono';
import { apiSuccess, AdminPermission } from '@agentcms/shared';
import type { AppBindings } from '../../http/context.js';
import type { Services } from '../../services.js';
import {
  UnauthorizedError,
  ValidationError,
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../errors/app-error.js';
import { requireAdminAuth } from '../../middleware/require-admin-auth.js';
import { requirePermission } from '../../middleware/require-permission.js';
import { findAdminById, canAccessSite } from '../../auth/admin-identity.js';
import {
  createSite,
  updateSite,
  deleteSite,
  listAccessibleSites,
  getSiteById,
  serializeSite,
} from '../../sites/site-service.js';
import { seedSiteContent } from '../../sites/seed-site-content.js';

interface CreateSiteBody {
  name?: unknown;
  slug?: unknown;
  defaultLocale?: unknown;
  timezone?: unknown;
  status?: unknown;
}

interface UpdateSiteBody {
  name?: unknown;
  domain?: unknown;
  defaultLocale?: unknown;
  timezone?: unknown;
  status?: unknown;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

/**
 * Asserts the authenticated admin may manage the given site, throwing 403
 * otherwise. Platform admins (tenant_id NULL) pass for any site; site admins
 * only for sites they're assigned. Shared by the per-site payment endpoints.
 */
async function assertSiteAccess(
  db: Services['db'],
  auth: { actorId: string },
  tenantId: string,
): Promise<void> {
  const user = await findAdminById(db, auth.actorId);
  if (!user) throw new UnauthorizedError('Account no longer exists');
  const allowed = await canAccessSite(
    db,
    { id: user.id, tenantId: user.tenantId },
    tenantId,
  );
  if (!allowed) throw new ForbiddenError('No access to the requested site');
}

export function createSiteRoutes(services: Services): Hono<AppBindings> {
  const router = new Hono<AppBindings>();
  const { db, accessTokens } = services;

  router.use('*', requireAdminAuth(accessTokens));

  // Per-site SMTP (email) config. GET returns a SECRET-FREE view; PUT upserts
  // (password encrypted at rest); POST /test sends a test email through the
  // site's resolved notifier. Mounted before /:id so "smtp" isn't captured as a
  // site id.
  router.get(
    '/:id/smtp',
    requirePermission(AdminPermission.ManageSites),
    async (c) => {
      const tenantId = c.req.param('id');
      await assertSiteAccess(db, c.get('auth')!, tenantId);
      const view = await services.smtpConfig.getPublicView(tenantId);
      return c.json(
        apiSuccess(
          view ?? {
            configured: false,
            enabled: false,
            host: '',
            port: 587,
            username: '',
            fromAddress: '',
            hasPassword: false,
          },
        ),
      );
    },
  );

  router.put(
    '/:id/smtp',
    requirePermission(AdminPermission.ManageSites),
    async (c) => {
      const tenantId = c.req.param('id');
      await assertSiteAccess(db, c.get('auth')!, tenantId);
      const body = (await c.req.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const view = await services.smtpConfig.upsert(tenantId, {
        host: str(body.host) ?? '',
        port: typeof body.port === 'number' ? body.port : undefined,
        username: str(body.username),
        fromAddress: str(body.fromAddress) ?? '',
        // Password is optional on update (omit to keep the stored value).
        password: str(body.password),
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      });
      return c.json(apiSuccess(view));
    },
  );

  router.post(
    '/:id/smtp/test',
    requirePermission(AdminPermission.ManageSites),
    async (c) => {
      const tenantId = c.req.param('id');
      await assertSiteAccess(db, c.get('auth')!, tenantId);
      const body = (await c.req.json().catch(() => ({}))) as { to?: unknown };
      const to = str(body.to)?.trim();
      if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
        throw new ValidationError('A valid recipient is required', {
          to: ['invalid'],
        });
      }
      // Only send when this site has real per-site SMTP enabled; otherwise a
      // "test" would silently hit the process fallback (env SMTP or console) and
      // look like success. Refuse with 422 so the UI tells the admin to
      // configure SMTP first.
      const smtp = await services.smtpConfig.getDeliveryConfig(tenantId);
      if (!smtp) {
        throw new UnprocessableEntityError(
          'Per-site SMTP is not configured/enabled; save SMTP settings before sending a test email',
        );
      }
      const notify = await services.resolveNotifier(tenantId);
      await notify.sendEmail({
        to,
        subject: 'AgentCMS 测试邮件',
        body: '这是一封来自 AgentCMS 的测试邮件，说明邮件发送配置正常。',
      });
      return c.json(apiSuccess({ sent: true, to }));
    },
  );

  // Per-site Allinpay (SYB) payment credentials. GET returns a SECRET-FREE view
  // (identifiers + whether keys are set); PUT upserts, encrypting secrets at
  // rest. Mounted before /:id so "payments" isn't captured as a site id. The
  // target site is the :id in the path — platform admins manage any site; site
  // admins only sites they can access (enforced via canAccessSite below).
  router.get(
    '/:id/payments/allinpay',
    requirePermission(AdminPermission.ManageSites),
    async (c) => {
      const tenantId = c.req.param('id');
      await assertSiteAccess(db, c.get('auth')!, tenantId);
      const view = await services.allinpayConfig.getPublicView(tenantId);
      return c.json(
        apiSuccess(
          view ?? {
            configured: false,
            enabled: false,
            cusId: '',
            appId: '',
            signType: 'RSA2',
            gatewayUrl: '',
            hasPrivateKey: false,
            hasPublicKey: false,
          },
        ),
      );
    },
  );

  router.put(
    '/:id/payments/allinpay',
    requirePermission(AdminPermission.ManageSites),
    async (c) => {
      const tenantId = c.req.param('id');
      await assertSiteAccess(db, c.get('auth')!, tenantId);
      const body = (await c.req.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const view = await services.allinpayConfig.upsert(tenantId, {
        cusId: str(body.cusId) ?? '',
        appId: str(body.appId) ?? '',
        signType: str(body.signType),
        gatewayUrl: str(body.gatewayUrl) ?? '',
        // Secrets are optional on update (omit to keep the stored value).
        privateKey: str(body.privateKey),
        publicKey: str(body.publicKey),
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      });
      return c.json(apiSuccess(view));
    },
  );

  router.get(
    '/:id/payments/stripe',
    requirePermission(AdminPermission.ManageSites),
    async (c) => {
      const tenantId = c.req.param('id');
      await assertSiteAccess(db, c.get('auth')!, tenantId);
      const view = await services.stripeConfig.getPublicView(tenantId);
      return c.json(
        apiSuccess(
          view ?? {
            configured: false,
            enabled: false,
            hasSecretKey: false,
            hasWebhookSecret: false,
          },
        ),
      );
    },
  );

  router.put(
    '/:id/payments/stripe',
    requirePermission(AdminPermission.ManageSites),
    async (c) => {
      const tenantId = c.req.param('id');
      await assertSiteAccess(db, c.get('auth')!, tenantId);
      const body = (await c.req.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const view = await services.stripeConfig.upsert(tenantId, {
        // Secrets are optional on update (omit to keep the stored value).
        secretKey: str(body.secretKey),
        webhookSecret: str(body.webhookSecret),
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      });
      return c.json(apiSuccess(view));
    },
  );

  router.get(
    '/:id/payments/alipay',
    requirePermission(AdminPermission.ManageSites),
    async (c) => {
      const tenantId = c.req.param('id');
      await assertSiteAccess(db, c.get('auth')!, tenantId);
      const view = await services.alipayConfig.getPublicView(tenantId);
      return c.json(
        apiSuccess(
          view ?? {
            configured: false,
            enabled: false,
            appId: '',
            gatewayUrl: '',
            hasPrivateKey: false,
            hasPublicKey: false,
          },
        ),
      );
    },
  );

  router.put(
    '/:id/payments/alipay',
    requirePermission(AdminPermission.ManageSites),
    async (c) => {
      const tenantId = c.req.param('id');
      await assertSiteAccess(db, c.get('auth')!, tenantId);
      const body = (await c.req.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const view = await services.alipayConfig.upsert(tenantId, {
        appId: str(body.appId) ?? '',
        gatewayUrl: str(body.gatewayUrl) ?? '',
        // Secrets are optional on update (omit to keep the stored value).
        privateKey: str(body.privateKey),
        publicKey: str(body.publicKey),
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      });
      return c.json(apiSuccess(view));
    },
  );

  router.get('/', async (c) => {
    const auth = c.get('auth')!;
    const user = await findAdminById(db, auth.actorId);
    if (!user) throw new UnauthorizedError('Account no longer exists');
    const sites = await listAccessibleSites(db, {
      id: user.id,
      tenantId: user.tenantId,
    });
    return c.json(apiSuccess({ items: sites.map(serializeSite) }));
  });

  router.post(
    '/',
    requirePermission(AdminPermission.ManageSites),
    async (c) => {
      const body = (await c.req.json().catch(() => ({}))) as CreateSiteBody;
      const site = await createSite(db, {
        name: str(body.name) ?? '',
        slug: str(body.slug) ?? '',
        defaultLocale: str(body.defaultLocale),
        timezone: str(body.timezone),
        status: str(body.status),
      });
      // Seed example content so the new site isn't an empty shell. Best-effort:
      // the site already exists, so a seeding failure must not fail the request.
      try {
        await seedSiteContent(db, {
          tenantId: site.id,
          actorId: c.get('auth')?.actorId ?? null,
        });
      } catch (err) {
        c.get('logger')?.warn(
          { err, tenantId: site.id },
          'site content seeding failed',
        );
      }
      return c.json(apiSuccess(serializeSite(site)), 201);
    },
  );

  router.get('/:id', async (c) => {
    const auth = c.get('auth')!;
    const user = await findAdminById(db, auth.actorId);
    if (!user) throw new UnauthorizedError('Account no longer exists');
    const id = c.req.param('id');
    const allowed = await canAccessSite(
      db,
      { id: user.id, tenantId: user.tenantId },
      id,
    );
    if (!allowed) throw new ForbiddenError('No access to the requested site');
    const site = await getSiteById(db, id);
    // canAccessSite already vetted access; a missing row here is a genuine 404.
    if (!site) throw new NotFoundError('Site not found');
    return c.json(apiSuccess(serializeSite(site)));
  });

  router.patch(
    '/:id',
    requirePermission(AdminPermission.ManageSites),
    async (c) => {
      const auth = c.get('auth')!;
      const user = await findAdminById(db, auth.actorId);
      if (!user) throw new UnauthorizedError('Account no longer exists');
      const id = c.req.param('id');
      const allowed = await canAccessSite(
        db,
        { id: user.id, tenantId: user.tenantId },
        id,
      );
      if (!allowed) throw new ForbiddenError('No access to the requested site');

      const body = (await c.req.json().catch(() => ({}))) as UpdateSiteBody;
      const site = await updateSite(db, id, {
        name: str(body.name),
        domain:
          body.domain === null ? null : str(body.domain),
        defaultLocale: str(body.defaultLocale),
        timezone: str(body.timezone),
        status: str(body.status),
      });
      if (!site) throw new ForbiddenError('No access to the requested site');
      return c.json(apiSuccess(serializeSite(site)));
    },
  );

  // Hard delete: cascades the entire site (content, orders, payments, users,
  // configs). Platform-admin only, and the body must echo the site slug as
  // `confirm` — a guard against deleting a site by id alone.
  router.delete(
    '/:id',
    requirePermission(AdminPermission.ManageSites),
    async (c) => {
      const auth = c.get('auth')!;
      const user = await findAdminById(db, auth.actorId);
      if (!user) throw new UnauthorizedError('Account no longer exists');
      // Only a platform admin (no single-site scope) may delete a whole site.
      if (user.tenantId !== null) {
        throw new ForbiddenError('Platform administrator access required');
      }
      const id = c.req.param('id');
      const body = (await c.req.json().catch(() => ({}))) as {
        confirm?: unknown;
      };
      const confirm = str(body.confirm) ?? c.req.query('confirm') ?? '';
      await deleteSite(db, id, confirm);
      return c.json(apiSuccess({ id, deleted: true }));
    },
  );

  router.post('/switch', async (c) => {
    const auth = c.get('auth')!;
    const body = (await c.req.json().catch(() => ({}))) as {
      tenantId?: unknown;
    };
    const tenantId = str(body.tenantId)?.trim();
    if (!tenantId) {
      throw new ValidationError('tenantId is required', {
        tenantId: ['required'],
      });
    }
    const user = await findAdminById(db, auth.actorId);
    if (!user) throw new UnauthorizedError('Account no longer exists');

    const site = await getSiteById(db, tenantId);
    if (!site) {
      // Do not reveal existence to unauthorized users beyond a generic 403.
      throw new ForbiddenError('No access to the requested site');
    }
    const allowed = await canAccessSite(
      db,
      { id: user.id, tenantId: user.tenantId },
      tenantId,
    );
    if (!allowed) {
      throw new ForbiddenError('No access to the requested site');
    }
    return c.json(apiSuccess({ activeSite: serializeSite(site) }));
  });

  return router;
}
