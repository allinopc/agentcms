/**
 * Content access decision service (Task 9.1).
 *
 * Decides whether a given viewer may read a piece of content based on the
 * content's access level. The decision is pure: it takes the content's access
 * level (+ password hash when relevant) and a description of the viewer, and
 * returns an allow/deny result with a machine-readable reason. The Public API
 * layer is responsible for loading content and translating the result into HTTP
 * status codes.
 *
 * Phase-3 policy:
 *  - public           → always allowed (anonymous included).
 *  - login_required   → allowed only for an active, logged-in frontend user.
 *  - member           → active logged-in user holding any active membership.
 *  - specific_plan    → active logged-in user holding an active membership for
 *    the content's required plan.
 *  - paid             → single-purchase content; allowed for an active logged-in
 *    user who holds a paid order for this content (the paid order is the
 *    entitlement). Anonymous/disabled/unpaid viewers are denied.
 *  - password         → allowed only when the request supplies a password whose
 *    hash matches the stored hash. The plaintext password is never stored.
 */

import { ContentAccessLevel, UserStatus } from '@agentcms/shared';
import { verifyPassword } from '../auth/password.js';

/** The viewer making a content request. */
export interface Viewer {
  /** Logged-in frontend user, or null for an anonymous request. */
  user: { id: string; tenantId: string; status: string } | null;
  /**
   * Membership snapshot for the user, resolved by the caller at request time
   * (omitted/undefined for anonymous viewers). Status is derived upstream so the
   * access decision stays a pure function of these inputs.
   */
  membership?: {
    /** True when the user holds any currently-active membership. */
    isActiveMember: boolean;
    /** Plan ids the user holds an active membership for. */
    activePlanIds: string[];
  };
  /**
   * Content ids the user has a paid order for (paid access level). Resolved by
   * the caller at request time; omitted/empty for anonymous viewers.
   */
  paidContentIds?: string[];
}

/** Per-request inputs that some access levels need (e.g. password). */
export interface AccessRequestContext {
  /** Plaintext password supplied with the request (password-protected content). */
  password?: string;
}

export type AccessDenyReason =
  | 'login_required'
  | 'user_disabled'
  | 'membership_required'
  | 'plan_required'
  | 'payment_required'
  | 'not_implemented'
  | 'password_required'
  | 'password_incorrect';

export type AccessDecision =
  | { allowed: true }
  | { allowed: false; reason: AccessDenyReason };

const ALLOW: AccessDecision = { allowed: true };

function deny(reason: AccessDenyReason): AccessDecision {
  return { allowed: false, reason };
}

/** The subset of a content entry the access check needs. */
export interface AccessSubject {
  /** Entry id — needed to match a paid order for `paid` content. */
  id?: string;
  accessLevel: string;
  accessPasswordHash: string | null;
  /** Required membership plan when accessLevel = specific_plan. */
  requiredPlanId?: string | null;
}

/**
 * Returns whether the viewer may read the subject.
 *
 * Async because the password level verifies a hash.
 */
export async function checkContentAccess(
  subject: AccessSubject,
  viewer: Viewer,
  ctx: AccessRequestContext = {},
): Promise<AccessDecision> {
  switch (subject.accessLevel) {
    case ContentAccessLevel.Public:
      return ALLOW;

    case ContentAccessLevel.LoginRequired: {
      if (!viewer.user) return deny('login_required');
      if (viewer.user.status !== UserStatus.Active) {
        return deny('user_disabled');
      }
      return ALLOW;
    }

    // Member content: any active membership grants access. The viewer must be a
    // logged-in active user who holds a currently-active membership.
    case ContentAccessLevel.Member: {
      if (!viewer.user) return deny('login_required');
      if (viewer.user.status !== UserStatus.Active) {
        return deny('user_disabled');
      }
      if (!viewer.membership?.isActiveMember) {
        return deny('membership_required');
      }
      return ALLOW;
    }

    // Specific-plan content: the viewer must hold an active membership for the
    // exact plan the content requires.
    case ContentAccessLevel.SpecificPlan: {
      if (!viewer.user) return deny('login_required');
      if (viewer.user.status !== UserStatus.Active) {
        return deny('user_disabled');
      }
      // Misconfigured content (specific_plan but no plan set): fail closed.
      if (!subject.requiredPlanId) return deny('plan_required');
      const holds = viewer.membership?.activePlanIds.includes(
        subject.requiredPlanId,
      );
      return holds ? ALLOW : deny('plan_required');
    }

    // Paid (single-purchase) content: the viewer must be an active logged-in
    // user who holds a paid order for this content. The paid order is the
    // entitlement (resolved into paidContentIds by the caller).
    case ContentAccessLevel.Paid: {
      if (!viewer.user) return deny('login_required');
      if (viewer.user.status !== UserStatus.Active) {
        return deny('user_disabled');
      }
      // Misconfigured content (paid level but no id to match): fail closed.
      if (!subject.id) return deny('payment_required');
      const paid = viewer.paidContentIds?.includes(subject.id);
      return paid ? ALLOW : deny('payment_required');
    }

    case ContentAccessLevel.Password: {
      if (!subject.accessPasswordHash) {
        // Misconfigured content (password level but no hash): fail closed.
        return deny('password_required');
      }
      if (!ctx.password) return deny('password_required');
      const ok = await verifyPassword(ctx.password, subject.accessPasswordHash);
      return ok ? ALLOW : deny('password_incorrect');
    }

    default:
      // Unknown access level: fail closed.
      return deny('not_implemented');
  }
}
