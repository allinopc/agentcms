/**
 * Session store (Zustand).
 *
 * Holds the auth token and the currently-selected site id. The current site
 * drives the `x-tenant-id` header on tenant-scoped requests; switching it is
 * how an admin changes the active site context.
 *
 * Persisted to localStorage so a reload keeps the session and selection — but
 * the access `token` is deliberately EXCLUDED from persistence (see
 * `partialize`): it lives in memory only. On reload it is re-derived by
 * exchanging the persisted `refreshToken` for a fresh access token (see
 * RequireAuth). Keeping the short-lived, broadly-used access token out of
 * localStorage limits the blast radius of an XSS read, and avoids serving a
 * stale token (15-minute TTL) after a reload.
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface SessionState {
  token: string | null;
  refreshToken: string | null;
  currentSiteId: string | null;
  /** Permission action keys granted to the current admin (from /me). */
  permissions: string[];
  setToken: (token: string | null) => void;
  setRefreshToken: (token: string | null) => void;
  setCurrentSite: (siteId: string | null) => void;
  setPermissions: (permissions: string[]) => void;
  clear: () => void;
}

export const useSessionStore = create<SessionState>()(
  persist(
    (set) => ({
      token: null,
      refreshToken: null,
      currentSiteId: null,
      permissions: [],
      setToken: (token) => set({ token }),
      setRefreshToken: (refreshToken) => set({ refreshToken }),
      setCurrentSite: (siteId) => set({ currentSiteId: siteId }),
      setPermissions: (permissions) => set({ permissions }),
      clear: () =>
        set({
          token: null,
          refreshToken: null,
          currentSiteId: null,
          permissions: [],
        }),
    }),
    {
      name: 'agentcms-admin-session',
      // Persist only non-sensitive, reload-survivable session state. The access
      // `token` is intentionally omitted so it never touches localStorage; it
      // is re-derived from `refreshToken` on load. New fields must be added
      // here explicitly rather than persisted by default.
      partialize: (s) => ({
        refreshToken: s.refreshToken,
        currentSiteId: s.currentSiteId,
        permissions: s.permissions,
      }),
    },
  ),
);
