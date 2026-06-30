/**
 * Route guard for authenticated areas.
 *
 * Auth state is split: the access `token` lives in memory only (lost on
 * reload), while the `refreshToken` is persisted. So on a fresh load there is
 * usually no access token yet — we re-derive one by exchanging the refresh
 * token before deciding anything:
 *
 *  - token present            → render the protected subtree.
 *  - no token, refresh token   → attempt a one-shot refresh; show a loading
 *                                state while it is in flight. Never render the
 *                                protected page (avoids a flash) and never
 *                                redirect prematurely.
 *  - no token, no refresh token → redirect to /login immediately, before
 *                                rendering any protected content.
 *
 * A failed refresh (expired/revoked) clears the session and falls through to
 * the redirect.
 */

import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Spin } from 'antd';
import { useSessionStore } from '../../store/session.js';
import { refreshAccessToken } from '../../api/client.js';

export function RequireAuth() {
  const token = useSessionStore((s) => s.token);
  const refreshToken = useSessionStore((s) => s.refreshToken);
  const location = useLocation();

  // Re-derive the in-memory access token from the persisted refresh token on
  // load. `idle` until we know whether a refresh is needed; `pending` while it
  // runs; `done` once settled (success populates the store token, failure
  // leaves it null and we redirect).
  const [refreshState, setRefreshState] = useState<'idle' | 'pending' | 'done'>(
    'idle',
  );

  useEffect(() => {
    // Only attempt a refresh when we have no access token but do hold a refresh
    // token. With an access token already present there's nothing to do; with
    // no refresh token there's nothing to refresh from.
    if (token || !refreshToken) return;
    let cancelled = false;
    setRefreshState('pending');
    refreshAccessToken().finally(() => {
      if (!cancelled) setRefreshState('done');
    });
    return () => {
      cancelled = true;
    };
  }, [token, refreshToken]);

  if (token) {
    return <Outlet />;
  }

  // No access token. If we can refresh, wait for it rather than flashing the
  // protected page or bouncing to login prematurely.
  if (refreshToken && refreshState !== 'done') {
    return (
      <div
        data-testid="auth-bootstrapping"
        style={{ display: 'flex', justifyContent: 'center', padding: 48 }}
      >
        <Spin />
      </div>
    );
  }

  // No token and either no refresh token or a refresh that failed: redirect
  // without rendering protected content.
  return <Navigate to="/login" replace state={{ from: location }} />;
}
