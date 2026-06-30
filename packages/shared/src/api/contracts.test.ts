import { describe, it, expect } from 'vitest';
import {
  apiSuccess,
  apiError,
  ApiErrorCode,
  type ApiResponse,
  type Paginated,
} from './contracts.js';

describe('api contracts', () => {
  it('apiSuccess builds an ok envelope', () => {
    const res = apiSuccess({ id: '1' });
    expect(res.ok).toBe(true);
    expect(res.data).toEqual({ id: '1' });
  });

  it('apiError builds an error envelope with a stable code', () => {
    const res = apiError(ApiErrorCode.NotFound, 'missing', {
      requestId: 'req-1',
    });
    expect(res.ok).toBe(false);
    expect(res.error.code).toBe('not_found');
    expect(res.error.requestId).toBe('req-1');
  });

  it('error code set covers the standard cases', () => {
    expect(Object.values(ApiErrorCode)).toEqual([
      'validation_error',
      'unauthorized',
      'forbidden',
      'not_found',
      'conflict',
      'unprocessable_entity',
      'rate_limited',
      'internal_error',
    ]);
  });

  it('response union narrows on ok', () => {
    const res: ApiResponse<number> = apiSuccess(42);
    if (res.ok) {
      expect(res.data).toBe(42);
    } else {
      throw new Error('expected success');
    }
  });

  it('paginated payload shape', () => {
    const page: Paginated<string> = {
      items: ['a', 'b'],
      page: 1,
      pageSize: 10,
      total: 2,
    };
    expect(page.items).toHaveLength(2);
    expect(page.total).toBe(2);
  });
});
