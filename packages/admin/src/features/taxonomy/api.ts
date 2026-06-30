/**
 * Category + tag admin API (categories CRUD, tags create/list/delete).
 *
 * Mirrors routes/admin/{categories,tags}.ts. Tenant scope travels via the
 * active site id. Tags are flat (name/slug); categories support an optional
 * parent + sort + enabled flag, but the admin UI keeps them flat for now.
 */

import { apiRequest } from '../../api/client.js';

export interface Category {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  sort: number;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Tag {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
}

export async function fetchCategories(
  token: string,
  siteId: string,
): Promise<Category[]> {
  const data = await apiRequest<{ items: Category[] }>(
    '/api/admin/categories',
    { token, tenantId: siteId },
  );
  return data.items;
}

export async function createCategory(
  token: string,
  siteId: string,
  input: { name: string; slug: string },
): Promise<Category> {
  return apiRequest<Category>('/api/admin/categories', {
    method: 'POST',
    token,
    tenantId: siteId,
    body: input,
  });
}

export async function deleteCategory(
  token: string,
  siteId: string,
  id: string,
): Promise<void> {
  await apiRequest(`/api/admin/categories/${id}`, {
    method: 'DELETE',
    token,
    tenantId: siteId,
  });
}

export async function fetchTags(token: string, siteId: string): Promise<Tag[]> {
  const data = await apiRequest<{ items: Tag[] }>('/api/admin/tags', {
    token,
    tenantId: siteId,
  });
  return data.items;
}

export async function createTag(
  token: string,
  siteId: string,
  input: { name: string; slug: string },
): Promise<Tag> {
  return apiRequest<Tag>('/api/admin/tags', {
    method: 'POST',
    token,
    tenantId: siteId,
    body: input,
  });
}

export async function deleteTag(
  token: string,
  siteId: string,
  id: string,
): Promise<void> {
  await apiRequest(`/api/admin/tags/${id}`, {
    method: 'DELETE',
    token,
    tenantId: siteId,
  });
}
