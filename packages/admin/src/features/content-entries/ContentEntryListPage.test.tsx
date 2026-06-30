/**
 * ContentEntryListPage tests.
 *
 * Confirms the table renders entry title with status + review-status tags, and
 * that with no current site the page shows an empty state without calling the
 * API.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ContentEntryListPage } from './ContentEntryListPage.js';
import { useSessionStore } from '../../store/session.js';
import * as api from './api.js';
import type { ContentEntry } from './api.js';

const ENTRIES: ContentEntry[] = [
  {
    id: 'e1',
    tenantId: 'site-a',
    modelId: 'm1',
    entryGroupId: 'g1',
    title: 'My Post',
    slug: 'my-post',
    locale: 'default',
    data: {},
    status: 'draft',
    reviewStatus: 'pending',
    accessLevel: 'public',
    authorId: null,
    scheduledAt: null,
    publishedAt: null,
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
        <ContentEntryListPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  useSessionStore.setState({
    token: 'tok',
    currentSiteId: null,
    permissions: [],
  });
});

describe('ContentEntryListPage', () => {
  it('renders entry title, status and review status', async () => {
    useSessionStore.setState({ token: 'tok', currentSiteId: 'site-a' });
    vi.spyOn(api, 'fetchContentEntries').mockResolvedValue(ENTRIES);
    renderPage();
    expect(await screen.findByText('My Post')).toBeInTheDocument();
    expect(screen.getByTestId('entry-status')).toHaveTextContent('草稿');
    expect(screen.getByTestId('entry-review-status')).toHaveTextContent(
      '待审核',
    );
  });

  it('shows an empty state and does not call the API without a site', async () => {
    const spy = vi.spyOn(api, 'fetchContentEntries').mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText(/请选择站点/)).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });
});
