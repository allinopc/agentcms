/**
 * Login orchestration hook.
 *
 * Runs the two-step sign-in: authenticate for tokens, then load the profile to
 * populate permissions and pick a default site. Token + refresh token land in
 * the session store (persisted) so a reload keeps the session; the first
 * accessible site becomes the active one when none is selected yet.
 */

import { useState } from 'react';
import {
  loginRequest,
  fetchProfile,
  type AdminProfile,
} from '../../api/auth.js';
import { ApiClientError } from '../../api/client.js';
import { useSessionStore } from '../../store/session.js';

export interface UseLoginResult {
  submit: (email: string, password: string) => Promise<AdminProfile | null>;
  loading: boolean;
  /** Server-facing error message, or null. */
  error: string | null;
}

export function useLogin(): UseLoginResult {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setToken = useSessionStore((s) => s.setToken);
  const setRefreshToken = useSessionStore((s) => s.setRefreshToken);
  const setPermissions = useSessionStore((s) => s.setPermissions);
  const setCurrentSite = useSessionStore((s) => s.setCurrentSite);
  const clear = useSessionStore((s) => s.clear);

  async function submit(
    email: string,
    password: string,
  ): Promise<AdminProfile | null> {
    setLoading(true);
    setError(null);
    try {
      const tokens = await loginRequest(email, password);
      setToken(tokens.accessToken);
      setRefreshToken(tokens.refreshToken);

      const profile = await fetchProfile(tokens.accessToken);
      setPermissions(profile.permissions);
      // Default the active site to the first accessible one.
      if (profile.accessibleSites.length > 0) {
        setCurrentSite(profile.accessibleSites[0]!.id);
      }
      return profile;
    } catch (err) {
      // Roll back any partial session so a failed profile load can't leave a
      // dangling token.
      clear();
      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Unable to sign in. Please try again.';
      setError(message);
      return null;
    } finally {
      setLoading(false);
    }
  }

  return { submit, loading, error };
}
