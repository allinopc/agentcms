/**
 * ContentModelListPage tests.
 *
 * Confirms the table renders model name + slug from mocked API data, and that
 * with no current site the page shows an empty state without calling the API.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ContentModelListPage } from './ContentModelListPage.js';
import { useSessionStore } from '../../store/session.js';
import * as api from './api.js';
import type { ContentModel } from './api.js';

const MODELS: ContentModel[] = [
  {
    id: 'm1',
    tenantId: 'site-a',
    name: 'Article',
    slug: 'article',
    fields: [],
    enabled: true,
    createdAt: new Date('2024-01-01').toISOString(),
    updatedAt: new Date('2024-01-02').toISOString(),
  },
];

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ContentModelListPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  useSessionStore.setState({ token: 'tok', currentSiteId: null });
});

describe('ContentModelListPage', () => {
  it('renders model name and slug from the API', async () => {
    useSessionStore.setState({ token: 'tok', currentSiteId: 'site-a' });
    vi.spyOn(api, 'fetchContentModels').mockResolvedValue(MODELS);
    renderPage();
    expect(await screen.findByText('Article')).toBeInTheDocument();
    expect(screen.getByText('article')).toBeInTheDocument();
  });

  it('shows an empty state and does not call the API without a site', async () => {
    const spy = vi.spyOn(api, 'fetchContentModels').mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText(/请选择站点/)).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });
});
