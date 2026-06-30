/**
 * Hono application factory.
 *
 * Builds the app without binding a port so tests can drive it via in-memory
 * `app.request(...)` calls. The HTTP listener is started separately in
 * `index.ts`.
 *
 * Wiring order matters:
 *  1. request-logging middleware (assigns requestId + child logger, sets header)
 *  2. routes (health probes + /api/{admin,public,agent} groups)
 *  3. notFound + onError handlers (unified JSON envelopes)
 */

import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { createLogger, type Logger } from './logger/index.js';
import type { AppBindings } from './http/context.js';
import { requestLogger } from './http/request-logger.js';
import { rateLimit } from './middleware/rate-limit.js';
import { errorHandler, notFoundHandler } from './http/error-handler.js';
import { createHealthRoutes, type ReadinessChecks } from './routes/health.js';
import { createAdminRoutes } from './routes/admin/index.js';
import { createPublicRoutes } from './routes/public/index.js';
import { createAgentRoutes } from './routes/agent/index.js';
import { createMcpRoutes } from './routes/mcp/index.js';
import { createPaymentWebhookRoutes } from './routes/payment/webhook.js';
import type { NodeEnv } from './config/index.js';
import type { Services } from './services.js';

export interface CreateAppOptions {
  /** Root logger; one is created (silent in tests) if omitted. */
  logger?: Logger;
  /** Environment used to build a default logger when none is provided. */
  environment?: NodeEnv;
  /** Readiness dependency checks; default to always-ok stubs. */
  readinessChecks?: ReadinessChecks;
  /**
   * Services container (db, config, token/api-key services). Required for
   * authentication and management routes; when omitted the app still serves
   * health probes and ping endpoints.
   */
  services?: Services;
}

const okCheck = async () => ({ ok: true });

/** Creates and configures the Hono app instance. */
export function createApp(options: CreateAppOptions = {}): Hono<AppBindings> {
  const environment = options.environment ?? 'test';
  const logger = options.logger ?? createLogger({ environment });
  const readinessChecks: ReadinessChecks = options.readinessChecks ?? {
    database: okCheck,
    redis: okCheck,
  };

  const app = new Hono<AppBindings>();

  app.use('*', requestLogger(logger));

  // Security baseline: standard hardening headers on every response, and CORS
  // restricted to the configured origins (defaults to "*" when unset).
  app.use('*', secureHeaders());
  const corsOrigins = options.services?.config.corsOrigins ?? ['*'];
  app.use(
    '/api/*',
    cors({
      origin: corsOrigins.length === 1 && corsOrigins[0] === '*'
        ? '*'
        : corsOrigins,
      allowHeaders: ['Content-Type', 'Authorization', 'x-api-key', 'x-tenant-id'],
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    }),
  );

  // Rate-limit abuse-prone unauthenticated endpoints: a tight cap on
  // credential-guessing (brute-force / credential stuffing). Scoped to the
  // specific endpoints that accept guessable secrets — NOT the whole auth tree.
  // Token refresh (single-use rotated token), logout and /me require a valid
  // token already, so rate-limiting them only causes spurious logouts when
  // several tabs or admins share one client IP. Skipped under test so the
  // suite's repeated logins (one shared in-process bucket) aren't throttled.
  if (environment !== 'test') {
    const authLimiter = rateLimit({
      limit: options.services?.config.authRateLimitMax ?? 10,
      windowMs: 60_000,
    });
    for (const path of [
      '/api/admin/auth/login',
      '/api/public/auth/login',
      '/api/public/auth/register',
      '/api/public/auth/verify',
      '/api/public/auth/forgot-password',
      '/api/public/auth/reset-password',
      '/api/public/account/change-password',
    ]) {
      app.use(path, authLimiter);
    }
  }

  app.route('/', createHealthRoutes(readinessChecks));
  app.route('/api/admin', createAdminRoutes(options.services));
  app.route('/api/public', createPublicRoutes(options.services));
  app.route('/api/agent', createAgentRoutes(options.services));
  if (options.services) {
    app.route('/api/mcp', createMcpRoutes(options.services));
    app.route('/api/payment/webhook', createPaymentWebhookRoutes(options.services));
  }

  app.notFound(notFoundHandler);
  app.onError(errorHandler);

  return app;
}
