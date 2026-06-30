/**
 * Application error types.
 *
 * Every expected failure is expressed as an `AppError` carrying a stable
 * `ApiErrorCode` and the HTTP status it maps to. The global error handler turns
 * these into the shared `ApiError` JSON envelope. Unexpected errors (anything
 * not an `AppError`) are treated as internal errors and never leak a stack
 * trace to the client.
 */

import { ApiErrorCode } from '@agentcms/shared';

/** Field-level validation details, keyed by field name. */
export type ValidationDetails = Record<string, string[]>;

/**
 * Base class for all expected application errors.
 *
 * `status` is the HTTP status code; `code` is the stable machine-readable
 * error code surfaced to clients. `details` carries optional field-level
 * validation messages.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details?: ValidationDetails;

  constructor(
    status: number,
    code: ApiErrorCode,
    message: string,
    details?: ValidationDetails,
  ) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** 400 — request failed validation. */
export class ValidationError extends AppError {
  constructor(message = 'Validation failed', details?: ValidationDetails) {
    super(400, ApiErrorCode.Validation, message, details);
  }
}

/** 401 — authentication is missing or invalid. */
export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required') {
    super(401, ApiErrorCode.Unauthorized, message);
  }
}

/** 403 — authenticated but not permitted. */
export class ForbiddenError extends AppError {
  constructor(message = 'Permission denied') {
    super(403, ApiErrorCode.Forbidden, message);
  }
}

/** 404 — resource does not exist (or is not visible to this tenant). */
export class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(404, ApiErrorCode.NotFound, message);
  }
}

/** 409 — request conflicts with current state (e.g. duplicate slug). */
export class ConflictError extends AppError {
  constructor(message = 'Resource conflict') {
    super(409, ApiErrorCode.Conflict, message);
  }
}

/** 422 — request is well-formed but cannot be processed in the current state. */
export class UnprocessableEntityError extends AppError {
  constructor(message = 'Unprocessable entity') {
    super(422, ApiErrorCode.Unprocessable, message);
  }
}

/** 500 — unexpected internal failure. Message is generic by default. */
export class InternalError extends AppError {
  constructor(message = 'Internal server error') {
    super(500, ApiErrorCode.Internal, message);
  }
}
