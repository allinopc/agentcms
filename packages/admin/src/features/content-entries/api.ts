/**
 * Content-entry API types + calls for the admin SPA.
 *
 * Mirrors the backend `serializeEntry` shape from
 * `routes/admin/content-entries.ts`. Every call is tenant-scoped via the active
 * site id (x-tenant-id) and requires the auth token.
 */

import { apiRequest } from '../../api/client.js';

export interface ContentEntry {
  id: string;
  tenantId: string;
  modelId: string;
  entryGroupId: string;
  title: string;
  slug: string;
  locale: string;
  data: Record<string, unknown>;
  status: string;
  reviewStatus: string;
  accessLevel: string;
  authorId: string | null;
  scheduledAt: string | null;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ListResponse {
  items: ContentEntry[];
}

/** Entry detail includes associated taxonomy. */
export interface ContentEntryDetail extends ContentEntry {
  categories: Array<{ id: string; name: string; slug: string }>;
  tags: Array<{ id: string; name: string; slug: string }>;
}

/** Fetches a single content entry (with taxonomy) for the active site. */
export async function fetchContentEntry(
  token: string,
  siteId: string,
  entryId: string,
): Promise<ContentEntryDetail> {
  return apiRequest<ContentEntryDetail>(
    `/api/admin/content-entries/${entryId}`,
    { token, tenantId: siteId },
  );
}

/** Lists content entries for the active site, optionally by model. */
export async function fetchContentEntries(
  token: string,
  siteId: string,
  modelId?: string,
): Promise<ContentEntry[]> {
  const query = modelId ? `?modelId=${encodeURIComponent(modelId)}` : '';
  const data = await apiRequest<ListResponse>(
    `/api/admin/content-entries${query}`,
    { token, tenantId: siteId },
  );
  return data.items;
}

export interface CreateDraftPayload {
  modelId: string;
  title: string;
  slug: string;
  locale?: string;
  data: Record<string, unknown>;
  accessLevel?: string;
}

/** Creates a draft content entry on the active site. */
export async function createDraftRequest(
  token: string,
  siteId: string,
  payload: CreateDraftPayload,
): Promise<ContentEntry> {
  return apiRequest<ContentEntry>('/api/admin/content-entries', {
    method: 'POST',
    token,
    tenantId: siteId,
    body: payload,
  });
}

export interface UpdateDraftPayload {
  title?: string;
  slug?: string;
  data?: Record<string, unknown>;
  accessLevel?: string;
}

/** Edits a draft entry (requires edit_content server-side). */
export async function updateDraftRequest(
  token: string,
  siteId: string,
  entryId: string,
  payload: UpdateDraftPayload,
): Promise<ContentEntry> {
  return apiRequest<ContentEntry>(`/api/admin/content-entries/${entryId}`, {
    method: 'PATCH',
    token,
    tenantId: siteId,
    body: payload,
  });
}

/** A single version snapshot from an entry's history. */
export interface ContentVersion {
  id: string;
  entryId: string;
  action: string;
  actorType: string;
  actorId: string;
  snapshot: Record<string, unknown>;
  createdAt: string;
}

/** Lists an entry's version history (newest first per backend). */
export async function fetchContentVersions(
  token: string,
  siteId: string,
  entryId: string,
): Promise<ContentVersion[]> {
  const data = await apiRequest<{ items: ContentVersion[] }>(
    `/api/admin/content-entries/${entryId}/versions`,
    { token, tenantId: siteId },
  );
  return data.items;
}

/** Replaces an entry's category + tag associations. */
export async function setEntryTaxonomy(
  token: string,
  siteId: string,
  entryId: string,
  input: { categoryIds: string[]; tagIds: string[] },
): Promise<{
  categories: Array<{ id: string; name: string; slug: string }>;
  tags: Array<{ id: string; name: string; slug: string }>;
}> {
  return apiRequest(`/api/admin/content-entries/${entryId}/taxonomy`, {
    method: 'PUT',
    token,
    tenantId: siteId,
    body: input,
  });
}

/** Submits a draft for review. */
export async function submitForReviewRequest(
  token: string,
  siteId: string,
  entryId: string,
): Promise<ContentEntry> {
  return apiRequest<ContentEntry>(
    `/api/admin/content-entries/${entryId}/submit`,
    { method: 'POST', token, tenantId: siteId },
  );
}

/** Publishes an entry (requires publish_content permission server-side). */
export async function publishRequest(
  token: string,
  siteId: string,
  entryId: string,
): Promise<ContentEntry> {
  return apiRequest<ContentEntry>(
    `/api/admin/content-entries/${entryId}/publish`,
    { method: 'POST', token, tenantId: siteId },
  );
}

/** Schedules a draft to auto-publish at a future ISO time. */
export async function schedulePublishRequest(
  token: string,
  siteId: string,
  entryId: string,
  scheduledAt: string,
): Promise<ContentEntry> {
  return apiRequest<ContentEntry>(
    `/api/admin/content-entries/${entryId}/schedule`,
    { method: 'POST', token, tenantId: siteId, body: { scheduledAt } },
  );
}

/** Cancels a pending scheduled publish. */
export async function cancelScheduleRequest(
  token: string,
  siteId: string,
  entryId: string,
): Promise<ContentEntry> {
  return apiRequest<ContentEntry>(
    `/api/admin/content-entries/${entryId}/cancel-schedule`,
    { method: 'POST', token, tenantId: siteId },
  );
}
