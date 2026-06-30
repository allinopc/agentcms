/**
 * Shared API response and context contracts.
 *
 * All HTTP APIs (Admin / Public / Agent) return RESTful JSON using these
 * envelope types. Errors carry a stable machine-readable `code`.
 */

import type { ActorType } from '../domain/enums.js';

/** Stable error codes returned across APIs. */
export const ApiErrorCode = {
  Validation: 'validation_error',
  Unauthorized: 'unauthorized',
  Forbidden: 'forbidden',
  NotFound: 'not_found',
  Conflict: 'conflict',
  Unprocessable: 'unprocessable_entity',
  RateLimited: 'rate_limited',
  Internal: 'internal_error',
} as const;
export type ApiErrorCode = (typeof ApiErrorCode)[keyof typeof ApiErrorCode];

/** Successful response envelope. */
export interface ApiSuccess<T> {
  ok: true;
  data: T;
}

/** Error response envelope. Never includes stack traces or secrets. */
export interface ApiError {
  ok: false;
  error: {
    code: ApiErrorCode;
    message: string;
    /** Optional field-level validation details. */
    details?: Record<string, string[]>;
    /** Correlates with server logs. */
    requestId?: string;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

/** Pagination request parameters. */
export interface PaginationParams {
  page: number;
  pageSize: number;
}

/** Paginated payload, used as the `data` of an ApiSuccess. */
export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

/** Authenticated identity resolved by auth middleware. */
export interface AuthContext {
  actorType: ActorType;
  actorId: string;
  /** Permission action keys granted to this actor. */
  permissions: string[];
}

/** Resolved tenant (site) scope for a request. Null tenantId = platform level. */
export interface TenantContext {
  tenantId: string | null;
}

/** Helper to build a success envelope. */
export function apiSuccess<T>(data: T): ApiSuccess<T> {
  return { ok: true, data };
}

/** Helper to build an error envelope. */
export function apiError(
  code: ApiErrorCode,
  message: string,
  extra?: { details?: Record<string, string[]>; requestId?: string },
): ApiError {
  return {
    ok: false,
    error: { code, message, ...extra },
  };
}
