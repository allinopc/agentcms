/**
 * Content-model API types + calls for the admin SPA.
 *
 * Mirrors the backend `serializeModel` shape from
 * `routes/admin/content-models.ts`. Tenant scope travels via the active site id
 * (x-tenant-id), so every call requires both the auth token and a site id.
 */

import { apiRequest } from '../../api/client.js';
import type { ContentFieldDefinition } from '@agentcms/shared';

export interface ContentModel {
  id: string;
  tenantId: string;
  name: string;
  slug: string;
  fields: ContentFieldDefinition[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

interface ListResponse {
  items: ContentModel[];
}

/** Lists content models for the active site. */
export async function fetchContentModels(
  token: string,
  siteId: string,
): Promise<ContentModel[]> {
  const data = await apiRequest<ListResponse>('/api/admin/content-models', {
    token,
    tenantId: siteId,
  });
  return data.items;
}

export interface CreateContentModelPayload {
  name: string;
  slug: string;
  fields: ContentFieldDefinition[];
  enabled?: boolean;
}

/** Creates a content model on the active site. */
export async function createContentModelRequest(
  token: string,
  siteId: string,
  payload: CreateContentModelPayload,
): Promise<ContentModel> {
  return apiRequest<ContentModel>('/api/admin/content-models', {
    method: 'POST',
    token,
    tenantId: siteId,
    body: payload,
  });
}

export type UpdateContentModelPayload = Partial<CreateContentModelPayload>;

/** Updates a content model on the active site (partial). */
export async function updateContentModelRequest(
  token: string,
  siteId: string,
  id: string,
  payload: UpdateContentModelPayload,
): Promise<ContentModel> {
  return apiRequest<ContentModel>(`/api/admin/content-models/${id}`, {
    method: 'PATCH',
    token,
    tenantId: siteId,
    body: payload,
  });
}

/** Deletes a content model. Backend refuses when entries still reference it. */
export async function deleteContentModelRequest(
  token: string,
  siteId: string,
  id: string,
): Promise<void> {
  await apiRequest(`/api/admin/content-models/${id}`, {
    method: 'DELETE',
    token,
    tenantId: siteId,
  });
}
