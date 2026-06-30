/**
 * Request-logging middleware.
 *
 * Generates (or reuses an inbound) request id, binds a child logger to it,
 * echoes it back in the `x-request-id` response header, and logs one structured
 * line per request with method, path, status, and duration in milliseconds.
 */

import { createMiddleware } from 'hono/factory';
import {
  generateRequestId,
  childLoggerForRequest,
  type Logger,
} from '../logger/index.js';
import { type AppBindings, REQUEST_ID_HEADER } from './context.js';

/**
 * Builds the request-logging middleware bound to a root logger.
 *
 * An inbound `x-request-id` header is honored for cross-service correlation;
 * otherwise a fresh id is generated.
 */
export function requestLogger(rootLogger: Logger) {
  return createMiddleware<AppBindings>(async (c, next) => {
    const inbound = c.req.header(REQUEST_ID_HEADER);
    const requestId =
      inbound && inbound.trim() !== '' ? inbound : generateRequestId();
    const logger = childLoggerForRequest(rootLogger, requestId);

    c.set('requestId', requestId);
    c.set('logger', logger);
    c.header(REQUEST_ID_HEADER, requestId);

    // Use a monotonically-meaningful elapsed measure without relying on
    // Date.now()/performance wall-clock semantics in the hot path.
    const start = performance.now();
    await next();
    const durationMs = Math.round((performance.now() - start) * 1000) / 1000;

    logger.info(
      {
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        durationMs,
      },
      'request completed',
    );
  });
}
