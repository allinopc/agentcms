/**
 * Server entrypoint.
 *
 * Loads and validates configuration, initializes the structured logger, builds
 * the Hono app with live readiness checks, and starts the HTTP listener.
 * Configuration failures abort the process before anything starts.
 */

import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Redis } from 'ioredis';
import { loadConfig, loadDotEnv, ConfigError } from './config/index.js';
import { createLogger } from './logger/index.js';
import { createApp } from './app.js';
import { createRealReadinessChecks } from './readiness.js';
import { createDbClient } from './db/client.js';
import { createServices } from './services.js';
import { createRedisRevocation } from './auth/session-revocation.js';

function main(): void {
  loadDotEnv();
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      // Fail fast with a clear, aggregated message before anything else starts.
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }

  const logger = createLogger({ environment: config.nodeEnv });

  // Production posture checks — all soft warnings. Email is configured per-site
  // in the admin UI (no env SMTP tier), so there is nothing to check here for
  // mail; sites without their own SMTP log verification/reset mail to the
  // console until they set up a mailbox.
  if (config.nodeEnv === 'production') {
    if (!config.paymentBaseUrl) {
      logger.warn(
        'PAYMENT_BASE_URL is unset — payment webhook callbacks fall back to the frontend origin, which is usually unreachable for server-to-server callbacks',
      );
    }
  }

  // Catch otherwise-unhandled async failures so the process logs and exits
  // cleanly instead of dying with an opaque stack (or, worse, limping on in an
  // undefined state). Exit lets the orchestrator restart a clean instance.
  process.on('unhandledRejection', (reason) => {
    logger.error({ reason }, 'unhandled promise rejection');
    process.exit(1);
  });
  process.on('uncaughtException', (err) => {
    logger.error({ err }, 'uncaught exception');
    process.exit(1);
  });

  const { checks, close } = createRealReadinessChecks(config);
  const dbClient = createDbClient(config.databaseUrl);
  // Dedicated Redis client for session revocation (instant logout/ban).
  const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 2 });
  // Without an error listener, ioredis emits 'error' as an unhandled event and
  // a connection blip can crash the process. Log and let ioredis reconnect.
  redis.on('error', (err) => {
    logger.error({ err }, 'redis client error');
  });
  const sessionRevocation = createRedisRevocation(redis, {
    ttlSeconds: config.accessTokenTtlSeconds,
  });
  const services = createServices({
    config,
    db: dbClient.db,
    sessionRevocation,
  });
  const app = createApp({
    logger,
    environment: config.nodeEnv,
    readinessChecks: checks,
    services,
  });

  // Serve locally-stored media bytes under the configured public prefix. With
  // an R2 (or other CDN) backend this mount is unnecessary — the bucket serves
  // its own objects — so it lives in the real entrypoint, not the app factory.
  //
  // Defense-in-depth: media is user-uploaded, so force it to download rather
  // than render in-origin (Content-Disposition: attachment) and forbid MIME
  // sniffing. This neutralizes any active-content bytes (e.g. a legacy SVG
  // uploaded before the allowlist tightened) without trusting the stored type.
  app.use(`${config.mediaPublicPrefix}/*`, async (c, next) => {
    await next();
    c.header('Content-Disposition', 'attachment');
    c.header('X-Content-Type-Options', 'nosniff');
  });
  app.use(
    `${config.mediaPublicPrefix}/*`,
    serveStatic({
      root: config.mediaStorageDir,
      rewriteRequestPath: (path) =>
        path.slice(config.mediaPublicPrefix.length),
    }),
  );

  const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
    logger.info(
      { port: info.port, environment: config.nodeEnv },
      'HTTP server listening',
    );
  });

  // Scheduled-publish poller. ponytail: a 60s setInterval over the whole table
  // is fine at this scale; move to a job queue only if entry volume makes the
  // scan expensive. Errors are logged and swallowed so one bad cycle doesn't
  // kill the loop.
  const SCHEDULE_POLL_MS = 60_000;
  const scheduler = setInterval(() => {
    void services.contentEntries
      .publishDueEntries(new Date())
      .then((ids) => {
        if (ids.length > 0) {
          logger.info({ count: ids.length }, 'scheduled entries published');
        }
      })
      .catch((err) => logger.error({ err }, 'scheduled publish cycle failed'));
  }, SCHEDULE_POLL_MS);
  scheduler.unref();

  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'shutting down');
    clearInterval(scheduler);
    server.close(() => {
      void Promise.allSettled([close(), dbClient.close(), redis.quit()]).finally(
        () => process.exit(0),
      );
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main();
