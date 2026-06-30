/**
 * ContentEntryDetailPage tests.
 *
 * Covers the submit-for-review action (Step 3) and permission-gated publish
 * button visibility (Step 4): an editor with publish_content sees Publish; an
 * author without it does not.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AdminPermission } from '@agentcms/shared';
import { ContentEntryDetailPage } from './ContentEntryDetailPage.js';
import { useSessionStore } from '../../store/session.js';
import * as api from './api.js';
import * as modelApi from '../content-models/api.js';
import type { ContentEntryDetail } from './api.js';

const ENTRY: ContentEntryDetail = {
  id: 'e1',
  tenantId: 'site-a',
  modelId: 'm1',
  entryGroupId: 'g1',
  title: 'My Post',
  slug: 'my-post',
  locale: 'default',
  data: {},
  status: 'draft',
  reviewStatus: 'not_submitted',
  accessLevel: 'public',
  authorId: null,
  scheduledAt: null,
  publishedAt: null,
  createdAt: new Date('2024-01-01').toISOString(),
  updatedAt: new Date('2024-01-02').toISOString(),
  categories: [],
  tags: [],
};

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/content/e1']}>
        <Routes>
          <Route path="/content/:id" element={<ContentEntryDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  useSessionStore.setState({
    token: 'tok',
    currentSiteId: 'site-a',
    permissions: [],
  });
  vi.spyOn(api, 'fetchContentEntry').mockResolvedValue(ENTRY);
  vi.spyOn(api, 'fetchContentVersions').mockResolvedValue([]);
  vi.spyOn(modelApi, 'fetchContentModels').mockResolvedValue([]);
});

describe('ContentEntryDetailPage', () => {
  it('submits for review when the action is clicked', async () => {
    const submitSpy = vi
      .spyOn(api, 'submitForReviewRequest')
      .mockResolvedValue({ ...ENTRY, reviewStatus: 'pending' });
    renderPage();

    const btn = await screen.findByTestId('submit-review-btn');
    fireEvent.click(btn);
    await waitFor(() =>
      expect(submitSpy).toHaveBeenCalledWith('tok', 'site-a', 'e1'),
    );
  });

  it('shows the Publish button for a user with publish_content', async () => {
    useSessionStore.setState({
      permissions: [AdminPermission.PublishContent],
    });
    renderPage();
    expect(await screen.findByTestId('publish-btn')).toBeInTheDocument();
  });

  it('hides the Publish button for a user without publish_content', async () => {
    useSessionStore.setState({ permissions: [AdminPermission.CreateContent] });
    renderPage();
    // Wait for the entry to load, then assert the publish button is absent.
    await screen.findByTestId('submit-review-btn');
    expect(screen.queryByTestId('publish-btn')).not.toBeInTheDocument();
  });

  it('renders field values from the model definition', async () => {
    vi.spyOn(modelApi, 'fetchContentModels').mockResolvedValue([
      {
        id: 'm1',
        tenantId: 'site-a',
        name: 'Article',
        slug: 'article',
        fields: [{ key: 'body', label: 'Body', type: 'text' }],
        enabled: true,
        createdAt: new Date('2024-01-01').toISOString(),
        updatedAt: new Date('2024-01-01').toISOString(),
      },
    ]);
    vi.spyOn(api, 'fetchContentEntry').mockResolvedValue({
      ...ENTRY,
      data: { body: 'Hello world' },
    });
    renderPage();
    expect(await screen.findByTestId('field-value-body')).toHaveTextContent(
      'Hello world',
    );
  });

  it('disables Publish when the entry is already published', async () => {
    useSessionStore.setState({ permissions: [AdminPermission.PublishContent] });
    vi.spyOn(api, 'fetchContentEntry').mockResolvedValue({
      ...ENTRY,
      status: 'published',
    });
    renderPage();
    expect(await screen.findByTestId('publish-btn')).toBeDisabled();
  });
});
