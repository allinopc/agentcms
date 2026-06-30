import { describe, it, expect } from 'vitest';
import {
  AppError,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  InternalError,
} from './app-error.js';
import { ApiErrorCode } from '@agentcms/shared';

describe('AppError hierarchy', () => {
  it('maps each error type to the correct status and code', () => {
    const cases: Array<[AppError, number, string]> = [
      [new ValidationError(), 400, ApiErrorCode.Validation],
      [new UnauthorizedError(), 401, ApiErrorCode.Unauthorized],
      [new ForbiddenError(), 403, ApiErrorCode.Forbidden],
      [new NotFoundError(), 404, ApiErrorCode.NotFound],
      [new ConflictError(), 409, ApiErrorCode.Conflict],
      [new InternalError(), 500, ApiErrorCode.Internal],
    ];
    for (const [err, status, code] of cases) {
      expect(err).toBeInstanceOf(AppError);
      expect(err).toBeInstanceOf(Error);
      expect(err.status).toBe(status);
      expect(err.code).toBe(code);
      expect(err.message).toBeTruthy();
    }
  });

  it('carries field-level validation details', () => {
    const err = new ValidationError('bad input', {
      email: ['is required'],
    });
    expect(err.details).toEqual({ email: ['is required'] });
  });

  it('uses the subclass name as the error name', () => {
    expect(new NotFoundError().name).toBe('NotFoundError');
    expect(new ConflictError().name).toBe('ConflictError');
  });

  it('accepts custom messages', () => {
    expect(new ForbiddenError('no publish rights').message).toBe(
      'no publish rights',
    );
  });
});
