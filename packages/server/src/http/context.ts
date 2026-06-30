/**
 * Hono context typing.
 *
 * Variables stashed on the request context by middleware. Keeping this in one
 * place lets routes and handlers read `c.get('requestId')` / `c.get('logger')`
 * with full type safety.
 */

import type { Logger } from '../logger/index.js';
import type { AuthContext, TenantContext } from '@agentcms/shared';

/** Authenticated frontend (site) user, set by the optional public-auth middleware. */
export interface FrontendUserContext {
  userId: string;
  tenantId: string;
  status: string;
}

export interface AppBindings {
  Variables: {
    /** Correlation id generated per request; echoed in the response header. */
    requestId: string;
    /** Request-scoped child logger bound to the requestId. */
    logger: Logger;
    /** Authenticated identity, set by an auth middleware. */
    auth?: AuthContext;
    /** Resolved tenant scope, set by the tenant-resolution middleware. */
    tenant?: TenantContext;
    /**
     * Authenticated frontend user, set by the optional public-auth middleware.
     * Undefined/null means an anonymous public request.
     */
    frontendUser?: FrontendUserContext | null;
  };
}

/** Response header carrying the per-request correlation id. */
export const REQUEST_ID_HEADER = 'x-request-id';

/** Request header an admin uses to select the active site. */
export const TENANT_HEADER = 'x-tenant-id';
