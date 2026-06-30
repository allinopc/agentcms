/**
 * SPA entrypoint. Mounts the React tree into #root.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './i18n/index.js';
import { App } from './App.js';
import {
  setUnauthorizedHandler,
  setTokenRefresher,
} from './api/client.js';
import { refreshRequest } from './api/auth.js';
import { useSessionStore } from './store/session.js';

// When an authenticated request gets a 401 we could not recover from, the
// session is truly dead — drop it. RequireAuth observes the cleared token and
// redirects to /login.
setUnauthorizedHandler(() => {
  useSessionStore.getState().clear();
});

// Silent access-token renewal on 401: rotate the stored refresh token for a
// fresh access token so a 15-minute access TTL doesn't kick an active user to
// login. Concurrent 401s share one in-flight refresh (dedup) so we rotate the
// single-use refresh token exactly once.
let inFlightRefresh: Promise<string | null> | null = null;
setTokenRefresher(() => {
  if (inFlightRefresh) return inFlightRefresh;
  inFlightRefresh = (async () => {
    const { refreshToken, setToken, setRefreshToken } =
      useSessionStore.getState();
    if (!refreshToken) return null;
    try {
      const tokens = await refreshRequest(refreshToken);
      setToken(tokens.accessToken);
      setRefreshToken(tokens.refreshToken);
      return tokens.accessToken;
    } catch {
      // Refresh token expired/revoked — unrecoverable; caller drops session.
      return null;
    }
  })().finally(() => {
    inFlightRefresh = null;
  });
  return inFlightRefresh;
});

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root container #root not found');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
