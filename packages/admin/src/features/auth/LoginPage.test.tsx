/**
 * LoginPage tests.
 *
 * - empty submit surfaces client-side validation, no API call;
 * - a server auth failure shows the server error message;
 * - a successful login stores the token and navigates to the dashboard.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { LoginPage } from './LoginPage.js';
import { useSessionStore } from '../../store/session.js';
import * as authApi from '../../api/auth.js';
import { ApiClientError } from '../../api/client.js';

/** Renders the current location's path+search+hash for redirect assertions. */
function LocationProbe({ testid }: { testid: string }) {
  const loc = useLocation();
  return (
    <div data-testid={testid}>{`${loc.pathname}${loc.search}${loc.hash}`}</div>
  );
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<div data-testid="home">home</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useSessionStore.getState().clear();
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LoginPage', () => {
  it('shows validation errors on empty submit and does not call the API', async () => {
    const user = userEvent.setup();
    const loginSpy = vi.spyOn(authApi, 'loginRequest');

    renderPage();
    await user.click(screen.getByTestId('login-submit'));

    expect(await screen.findByText('请输入邮箱')).toBeInTheDocument();
    expect(screen.getByText('请输入密码')).toBeInTheDocument();
    expect(loginSpy).not.toHaveBeenCalled();
  });

  it('shows the server error on a failed login', async () => {
    const user = userEvent.setup();
    vi.spyOn(authApi, 'loginRequest').mockRejectedValue(
      new ApiClientError('unauthorized', 'Invalid email or password', 401),
    );

    renderPage();
    await user.type(screen.getByTestId('login-email'), 'admin@x.test');
    await user.type(screen.getByTestId('login-password'), 'wrong');
    await user.click(screen.getByTestId('login-submit'));

    expect(await screen.findByTestId('login-error')).toHaveTextContent(
      'Invalid email or password',
    );
    expect(useSessionStore.getState().token).toBeNull();
  });

  it('stores token and navigates home on success', async () => {
    const user = userEvent.setup();
    vi.spyOn(authApi, 'loginRequest').mockResolvedValue({
      accessToken: 'at',
      refreshToken: 'rt',
      expiresAt: '2026-01-01T00:00:00.000Z',
    });
    vi.spyOn(authApi, 'fetchProfile').mockResolvedValue({
      id: 'u1',
      email: 'admin@x.test',
      displayName: 'Admin',
      tenantId: null,
      status: 'active',
      permissions: ['manage_sites'],
      accessibleSites: [
        {
          id: 'site-a',
          name: 'Site A',
          slug: 'a',
          domain: null,
          status: 'active',
          defaultLocale: 'en',
          timezone: 'UTC',
        },
      ],
      isPlatformAdmin: true,
    });

    renderPage();
    await user.type(screen.getByTestId('login-email'), 'admin@x.test');
    await user.type(screen.getByTestId('login-password'), 'secret12345');
    await user.click(screen.getByTestId('login-submit'));

    await waitFor(() => expect(screen.getByTestId('home')).toBeInTheDocument());
    const state = useSessionStore.getState();
    expect(state.token).toBe('at');
    expect(state.refreshToken).toBe('rt');
    expect(state.permissions).toEqual(['manage_sites']);
    expect(state.currentSiteId).toBe('site-a');
  });

  it('redirects to the origin location preserving search and hash', async () => {
    const user = userEvent.setup();
    vi.spyOn(authApi, 'loginRequest').mockResolvedValue({
      accessToken: 'at',
      refreshToken: 'rt',
      expiresAt: '2026-01-01T00:00:00.000Z',
    });
    vi.spyOn(authApi, 'fetchProfile').mockResolvedValue({
      id: 'u1',
      email: 'admin@x.test',
      displayName: 'Admin',
      tenantId: null,
      status: 'active',
      permissions: [],
      accessibleSites: [],
      isPlatformAdmin: true,
    });

    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/login',
            state: {
              from: {
                pathname: '/content',
                search: '?status=draft',
                hash: '#row',
              },
            },
          },
        ]}
      >
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/content"
            element={<LocationProbe testid="content-loc" />}
          />
        </Routes>
      </MemoryRouter>,
    );

    await user.type(screen.getByTestId('login-email'), 'admin@x.test');
    await user.type(screen.getByTestId('login-password'), 'secret12345');
    await user.click(screen.getByTestId('login-submit'));

    await waitFor(() =>
      expect(screen.getByTestId('content-loc')).toHaveTextContent(
        '/content?status=draft#row',
      ),
    );
  });
});
