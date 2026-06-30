/**
 * Admin-user + role management query/mutation hooks (RBAC, P2.5).
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSessionStore } from '../../store/session.js';
import {
  fetchAdminUsers,
  fetchAdminUser,
  createAdminUserRequest,
  updateAdminUserRequest,
  setAdminUserRolesRequest,
  setAdminUserSitesRequest,
  fetchRoles,
  createRoleRequest,
  updateRoleRequest,
  setRolePermissionsRequest,
  deleteRoleRequest,
  type AdminUser,
  type Role,
  type CreateAdminUserPayload,
} from './api.js';

export function useAdminUsers() {
  const token = useSessionStore((s) => s.token);
  return useQuery<AdminUser[]>({
    queryKey: ['admin-users'],
    queryFn: () => fetchAdminUsers(token as string),
    enabled: Boolean(token),
  });
}

export function useAdminUser(id: string | undefined) {
  const token = useSessionStore((s) => s.token);
  return useQuery<AdminUser>({
    queryKey: ['admin-user', id],
    queryFn: () => fetchAdminUser(token as string, id as string),
    enabled: Boolean(token) && Boolean(id),
  });
}

export function useCreateAdminUser() {
  const token = useSessionStore((s) => s.token);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateAdminUserPayload) =>
      createAdminUserRequest(token as string, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-users'] }),
  });
}

export function useUpdateAdminUser(id: string) {
  const token = useSessionStore((s) => s.token);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { displayName?: string; status?: string }) =>
      updateAdminUserRequest(token as string, id, payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
      void qc.invalidateQueries({ queryKey: ['admin-user', id] });
    },
  });
}

export function useSetAdminUserRoles(id: string) {
  const token = useSessionStore((s) => s.token);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (roleIds: string[]) =>
      setAdminUserRolesRequest(token as string, id, roleIds),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
      void qc.invalidateQueries({ queryKey: ['admin-user', id] });
    },
  });
}

export function useSetAdminUserSites(id: string) {
  const token = useSessionStore((s) => s.token);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (siteIds: string[]) =>
      setAdminUserSitesRequest(token as string, id, siteIds),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-users'] });
      void qc.invalidateQueries({ queryKey: ['admin-user', id] });
    },
  });
}

export function useRoles() {
  const token = useSessionStore((s) => s.token);
  return useQuery<Role[]>({
    queryKey: ['roles'],
    queryFn: () => fetchRoles(token as string),
    enabled: Boolean(token),
  });
}

export function useCreateRole() {
  const token = useSessionStore((s) => s.token);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { key: string; name: string; permissions?: string[] }) =>
      createRoleRequest(token as string, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['roles'] }),
  });
}

export function useUpdateRole(id: string) {
  const token = useSessionStore((s) => s.token);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { name: string }) =>
      updateRoleRequest(token as string, id, payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['roles'] }),
  });
}

export function useSetRolePermissions(id: string) {
  const token = useSessionStore((s) => s.token);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (permissions: string[]) =>
      setRolePermissionsRequest(token as string, id, permissions),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['roles'] }),
  });
}

export function useDeleteRole() {
  const token = useSessionStore((s) => s.token);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteRoleRequest(token as string, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['roles'] }),
  });
}
