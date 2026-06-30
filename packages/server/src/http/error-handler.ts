/**
 * Global error and not-found handlers.
 *
 * Converts thrown errors into the shared `ApiError` JSON envelope. Expected
 * `AppError`s surface their status, stable code, message, and validation
 * details. Anything else is logged with its stack and returned as a generic
 * 500 — stack traces never reach the client. Every error response carries the
 * request id for log correlation.
 */

import type { Context, ErrorHandler, NotFoundHandler } from 'hono';
import { apiError, ApiErrorCode } from '@agentcms/shared';
import { AppError } from '../errors/app-error.js';
import type { AppBindings } from './context.js';

function requestIdOf(c: Context<AppBindings>): string | undefined {
  // `get` is safe even if the logging middleware did not run (e.g. very early
  // failures); it simply returns undefined.
  return c.get('requestId');
}

/**
 * Postgres raises SQLSTATE 22P02 (invalid_text_representation) when a value
 * can't be cast to the column type — most commonly a non-UUID string handed to
 * a uuid column (a malformed id path param, tenant header, or filter query).
 * That's bad client input, not a server fault, so it must surface as 400, not
 * 500. The driver error may sit directly on the thrown value or on its `cause`
 * (drizzle wraps). Mirrors the SQLSTATE-sniffing in the service layer's
 * unique-violation helpers.
 */
function isInvalidTextRepresentation(err: unknown): boolean {
  const code = (err as { code?: unknown })?.code;
  const causeCode = (err as { cause?: { code?: unknown } })?.cause?.code;
  return code === '22P02' || causeCode === '22P02';
}

/** Hono global error handler. */
export const errorHandler: ErrorHandler<AppBindings> = (err, c) => {
  const requestId = requestIdOf(c);

  if (err instanceof AppError) {
    return c.json(
      apiError(err.code, err.message, {
        details: err.details,
        requestId,
      }),
      // Hono accepts a numeric status here; AppError statuses are valid codes.
      err.status as 400,
    );
  }

  // Unexpected: log the full error (including stack) server-side only.
  const logger = c.get('logger');
  if (logger) {
    logger.error({ err }, 'unhandled error');
  }

  // Malformed-input casts (e.g. non-UUID id/header/filter) are client errors:
  // map them to 400 instead of leaking a generic 500 with the wrong status.
  if (isInvalidTextRepresentation(err)) {
    return c.json(
      apiError(ApiErrorCode.Validation, 'Invalid request parameter', {
        requestId,
      }),
      400,
    );
  }

  return c.json(
    apiError(ApiErrorCode.Internal, 'Internal server error', { requestId }),
    500,
  );
};

/** Hono 404 handler returning the unified error envelope. */
export const notFoundHandler: NotFoundHandler<AppBindings> = (c) => {
  return c.json(
    apiError(ApiErrorCode.NotFound, 'Resource not found', {
      requestId: requestIdOf(c),
    }),
    404,
  );
};
