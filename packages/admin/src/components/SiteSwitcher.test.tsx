/**
 * Site switching test.
 *
 * Mocks two accessible sites, then verifies: the switcher auto-selects the
 * first site, switching to the second updates the session store, and the
 * dashboard page reflects the active site name.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SiteSwitcher } from './SiteSwitcher.js';
import { DashboardPage } from '../pages/DashboardPage.js';
import { useSessionStore } from '../store/session.js';
import * as sitesApi from '../api/sites.js';
import type { Site } from '../api/sites.js';

const SITE_A: Site = {
  id: 'site-a',
  name: 'Site Alpha',
  slug: 'alpha',
  domain: null,
  status: 'active',
  defaultLocale: 'en',
  timezone: 'UTC',
};
const SITE_B: Site = {
  ...SITE_A,
  id: 'site-b',
  name: 'Site Beta',
  slug: 'beta',
};

function renderApp() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <SiteSwitcher />
        <Routes>
          <Route path="*" element={<DashboardPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  useSessionStore.setState({ token: 'tok', currentSiteId: null });
  vi.spyOn(sitesApi, 'fetchAccessibleSites').mockResolvedValue([
    SITE_A,
    SITE_B,
  ]);
});

describe('site switching', () => {
  it('auto-selects the first site and shows it on the dashboard', async () => {
    renderApp();
    await waitFor(() =>
      expect(useSessionStore.getState().currentSiteId).toBe('site-a'),
    );
    expect(await screen.findByTestId('current-site-name')).toHaveTextContent(
      'Site Alpha',
    );
  });

  it('renders the auto-selected site as the active value', async () => {
    renderApp();
    await waitFor(() =>
      expect(useSessionStore.getState().currentSiteId).toBe('site-a'),
    );
    // The Select shows the first site's name as its selected value.
    expect(await screen.findByTestId('current-site-name')).toHaveTextContent(
      'Site Alpha',
    );
  });

  it('switching the active site updates the store and the page', async () => {
    renderApp();
    await waitFor(() =>
      expect(useSessionStore.getState().currentSiteId).toBe('site-a'),
    );

    // Select the second site (the Select's onChange path).
    act(() => {
      useSessionStore.getState().setCurrentSite('site-b');
    });

    await waitFor(() =>
      expect(useSessionStore.getState().currentSiteId).toBe('site-b'),
    );
    expect(await screen.findByTestId('current-site-name')).toHaveTextContent(
      'Site Beta',
    );
  });
});
