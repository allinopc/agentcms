/**
 * Media admin API types + calls (Phase 5).
 *
 * List/delete go through the shared `apiRequest` envelope. Upload sends
 * multipart/form-data, which `apiRequest` (JSON-only) can't model, so it uses a
 * direct fetch and unwraps the same envelope by hand.
 */

import { apiRequest, ApiClientError } from '../../api/client.js';
import type { ApiResponse } from '@agentcms/shared';

export interface MediaAsset {
  id: string;
  filename: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  uploadedByType: string;
  createdAt: string;
}

/** Lists media for the active site. */
export async function fetchMedia(
  token: string,
  siteId: string,
): Promise<{ items: MediaAsset[] }> {
  return apiRequest<{ items: MediaAsset[] }>('/api/admin/media', {
    token,
    tenantId: siteId,
  });
}

/** Uploads a file via multipart form; returns the created asset. */
export async function uploadMedia(
  token: string,
  siteId: string,
  file: File,
): Promise<MediaAsset> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch('/api/admin/media', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'x-tenant-id': siteId,
    },
    body: form,
  });
  const parsed = (await res.json()) as ApiResponse<MediaAsset>;
  if (!parsed.ok) {
    throw new ApiClientError(
      parsed.error.code,
      parsed.error.message,
      res.status,
    );
  }
  return parsed.data;
}

/** Deletes a media asset (object + row). */
export async function deleteMedia(
  token: string,
  siteId: string,
  id: string,
): Promise<void> {
  await apiRequest(`/api/admin/media/${id}`, {
    method: 'DELETE',
    token,
    tenantId: siteId,
  });
}
