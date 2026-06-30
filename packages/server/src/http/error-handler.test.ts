import { describe, it, expect } from 'vitest';
import { Hono } from 'hono';
import { errorHandler, notFoundHandler } from './error-handler.js';
import { requestLogger } from './request-logger.js';
import type { AppBindings } from './context.js';
import { createLogger } from '../logger/index.js';
import { ForbiddenError, ValidationError } from '../errors/app-error.js';

/** Minimal app wired with the logging middleware + error/404 handlers. */
function harness(): Hono<AppBindings> {
  const app = new Hono<AppBindings>();
  app.use('*', requestLogger(createLogger({ environment: 'test' })));
  app.get('/forbidden', () => {
    throw new ForbiddenError('no publish rights');
  });
  app.get('/invalid', () => {
    throw new ValidationError('bad', { email: ['required'] });
  });
  app.get('/boom', () => {
    throw new Error('secret internal detail with stack');
  });
  app.get('/bad-uuid', () => {
    // Simulate the pg driver's invalid_text_representation (e.g. a non-UUID
    // string cast to a uuid column) thrown directly.
    throw Object.assign(new Error('invalid input syntax for type uuid'), {
      code: '22P02',
    });
  });
  app.get('/bad-uuid-wrapped', () => {
    // Same SQLSTATE but nested on `cause`, as drizzle wraps driver errors.
    throw Object.assign(new Error('query failed'), {
      cause: { code: '22P02' },
    });
  });
  app.notFound(notFoundHandler);
  app.onError(errorHandler);
  return app;
}

describe('errorHandler', () => {
  it('maps an AppError to its status, code, and message', async () => {
    const res = await harness().request('/forbidden');
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('forbidden');
    expect(body.error.message).toBe('no publish rights');
    expect(body.error.requestId).toBeTruthy();
  });

  it('includes validation details for a ValidationError', async () => {
    const res = await harness().request('/invalid');
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe('validation_error');
    expect(body.error.details.email).toEqual(['required']);
  });

  it('returns a generic 500 for unexpected errors and never leaks the stack', async () => {
    const res = await harness().request('/boom');
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain('stack');
    expect(text).not.toContain('secret internal detail');
    const body = JSON.parse(text);
    expect(body.error.code).toBe('internal_error');
    expect(body.error.message).toBe('Internal server error');
    expect(body.error.requestId).toBeTruthy();
  });

  it('maps a Postgres 22P02 (invalid uuid cast) to a 400, not a 500', async () => {
    const res = await harness().request('/bad-uuid');
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe('validation_error');
    expect(body.error.requestId).toBeTruthy();
  });

  it('maps a 22P02 nested on cause (drizzle-wrapped) to a 400', async () => {
    const res = await harness().request('/bad-uuid-wrapped');
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe('validation_error');
  });
});

describe('notFoundHandler', () => {
  it('returns a unified 404 envelope', async () => {
    const res = await harness().request('/missing');
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body.error.code).toBe('not_found');
  });
});
