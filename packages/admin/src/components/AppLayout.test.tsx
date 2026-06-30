/**
 * AppLayout component test.
 *
 * Confirms the layout renders the three structural regions the back office
 * needs: sidebar navigation, top bar, and the site-switcher region.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppLayout } from './AppLayout.js';
import { useSessionStore } from '../store/session.js';
import * as sitesApi from '../api/sites.js';

function renderLayout() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/content']}>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/content" element={<div>content body</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  useSessionStore.setState({ token: 't', currentSiteId: null });
  vi.spyOn(sitesApi, 'fetchAccessibleSites').mockResolvedValue([]);
});

describe('AppLayout', () => {
  it('renders sidebar, header, and the site-switcher region', () => {
    renderLayout();
    expect(screen.getByTestId('app-sidebar')).toBeInTheDocument();
    expect(screen.getByTestId('app-header')).toBeInTheDocument();
    expect(screen.getByTestId('site-switcher-region')).toBeInTheDocument();
    expect(screen.getByTestId('app-brand')).toHaveTextContent('AgentCMS');
  });

  it('renders the navigation links', () => {
    renderLayout();
    expect(screen.getByRole('link', { name: '内容' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '站点' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'API 密钥' })).toBeInTheDocument();
  });
});
