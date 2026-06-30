/**
 * Membership plan + grant admin API types + calls.
 *
 * Mirrors the backend serialize shapes from `routes/admin/membership-plans.ts`
 * and the grant/cancel endpoints on `routes/admin/users.ts`. Every call is
 * tenant-scoped via the active site id and requires the auth token.
 */

import { apiRequest } from '../../api/client.js';

export interface MembershipPlan {
  id: string;
  tenantId: string;
  name: string;
  slug: string;
  type: string;
  priceCents: number;
  description: string | null;
  benefits: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MembershipRecord {
  id: string;
  planId: string;
  startAt: string;
  endAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
}

export interface CreatePlanInput {
  name: string;
  slug: string;
  type: string;
  priceCents?: number;
  description?: string | null;
  benefits?: string | null;
}

export interface UpdatePlanInput {
  name?: string;
  priceCents?: number;
  description?: string | null;
  benefits?: string | null;
  enabled?: boolean;
}

/** Lists membership plans for the active site. */
export async function fetchMembershipPlans(
  token: string,
  siteId: string,
): Promise<{ items: MembershipPlan[] }> {
  return apiRequest<{ items: MembershipPlan[] }>(
    '/api/admin/membership-plans',
    { token, tenantId: siteId },
  );
}

/** Creates a membership plan. */
export async function createMembershipPlan(
  token: string,
  siteId: string,
  input: CreatePlanInput,
): Promise<MembershipPlan> {
  return apiRequest<MembershipPlan>('/api/admin/membership-plans', {
    method: 'POST',
    token,
    tenantId: siteId,
    body: input,
  });
}

/** Updates mutable plan fields. */
export async function updateMembershipPlan(
  token: string,
  siteId: string,
  planId: string,
  input: UpdatePlanInput,
): Promise<MembershipPlan> {
  return apiRequest<MembershipPlan>(`/api/admin/membership-plans/${planId}`, {
    method: 'PATCH',
    token,
    tenantId: siteId,
    body: input,
  });
}

/** Deletes a membership plan. Rejects (409) if memberships still reference it. */
export async function deleteMembershipPlan(
  token: string,
  siteId: string,
  planId: string,
): Promise<void> {
  await apiRequest(`/api/admin/membership-plans/${planId}`, {
    method: 'DELETE',
    token,
    tenantId: siteId,
  });
}

/** Grants a plan to a site user. */
export async function grantMembership(
  token: string,
  siteId: string,
  userId: string,
  planId: string,
): Promise<MembershipRecord> {
  return apiRequest<MembershipRecord>(
    `/api/admin/users/${userId}/memberships`,
    { method: 'POST', token, tenantId: siteId, body: { planId } },
  );
}

/** Cancels one of a user's memberships. */
export async function cancelMembership(
  token: string,
  siteId: string,
  userId: string,
  membershipId: string,
): Promise<MembershipRecord> {
  return apiRequest<MembershipRecord>(
    `/api/admin/users/${userId}/memberships/${membershipId}/cancel`,
    { method: 'POST', token, tenantId: siteId },
  );
}
