/**
 * Admin-user + role management API (RBAC, P2.5).
 *
 * Mirrors the backend SerializedAdminUser / SerializedRole shapes from
 * routes/admin/admin-users.ts. All routes require manage_admin_users.
 */

import { apiRequest } from '../../api/client.js';

export interface AdminUserRoleRef {
  id: string;
  key: string;
  name: string;
}

export interface AdminUser {
  id: string;
  tenantId: string | null;
  email: string;
  displayName: string | null;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
  roles: AdminUserRoleRef[];
  siteIds: string[];
}

export interface Role {
  id: string;
  tenantId: string | null;
  key: string;
  name: string;
  isPreset: boolean;
  permissions: string[];
}

export interface CreateAdminUserPayload {
  email: string;
  password: string;
  displayName?: string;
  roleIds?: string[];
  siteIds?: string[];
}

export async function fetchAdminUsers(token: string): Promise<AdminUser[]> {
  const data = await apiRequest<{ items: AdminUser[] }>(
    '/api/admin/admin-users',
    { token },
  );
  return data.items;
}

export async function fetchAdminUser(
  token: string,
  id: string,
): Promise<AdminUser> {
  return apiRequest<AdminUser>(`/api/admin/admin-users/${id}`, { token });
}

export async function createAdminUserRequest(
  token: string,
  payload: CreateAdminUserPayload,
): Promise<AdminUser> {
  return apiRequest<AdminUser>('/api/admin/admin-users', {
    method: 'POST',
    token,
    body: payload,
  });
}

export async function updateAdminUserRequest(
  token: string,
  id: string,
  payload: { displayName?: string; status?: string },
): Promise<AdminUser> {
  return apiRequest<AdminUser>(`/api/admin/admin-users/${id}`, {
    method: 'PATCH',
    token,
    body: payload,
  });
}

export async function setAdminUserRolesRequest(
  token: string,
  id: string,
  roleIds: string[],
): Promise<AdminUser> {
  return apiRequest<AdminUser>(`/api/admin/admin-users/${id}/roles`, {
    method: 'PUT',
    token,
    body: { roleIds },
  });
}

export async function setAdminUserSitesRequest(
  token: string,
  id: string,
  siteIds: string[],
): Promise<AdminUser> {
  return apiRequest<AdminUser>(`/api/admin/admin-users/${id}/sites`, {
    method: 'PUT',
    token,
    body: { siteIds },
  });
}

// ---- Roles ----
export async function fetchRoles(token: string): Promise<Role[]> {
  const data = await apiRequest<{ items: Role[] }>('/api/admin/roles', {
    token,
  });
  return data.items;
}

export async function createRoleRequest(
  token: string,
  payload: { key: string; name: string; permissions?: string[] },
): Promise<Role> {
  return apiRequest<Role>('/api/admin/roles', {
    method: 'POST',
    token,
    body: payload,
  });
}

export async function updateRoleRequest(
  token: string,
  id: string,
  payload: { name: string },
): Promise<Role> {
  return apiRequest<Role>(`/api/admin/roles/${id}`, {
    method: 'PATCH',
    token,
    body: payload,
  });
}

export async function setRolePermissionsRequest(
  token: string,
  id: string,
  permissions: string[],
): Promise<Role> {
  return apiRequest<Role>(`/api/admin/roles/${id}/permissions`, {
    method: 'PUT',
    token,
    body: { permissions },
  });
}

export async function deleteRoleRequest(
  token: string,
  id: string,
): Promise<void> {
  await apiRequest(`/api/admin/roles/${id}`, { method: 'DELETE', token });
}
