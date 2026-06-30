/**
 * MediaListPage tests.
 *
 * Confirms the grid renders uploaded media, that with no current site the page
 * shows an empty state without calling the API, and that the upload button
 * routes the chosen file through the upload API.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MediaListPage } from './MediaListPage.js';
import { useSessionStore } from '../../store/session.js';
import * as api from './api.js';
import type { MediaAsset } from './api.js';

const ASSET: MediaAsset = {
  id: 'm1',
  filename: 'logo.png',
  url: '/media/site-a/abc.png',
  mimeType: 'image/png',
  sizeBytes: 2048,
  uploadedByType: 'admin',
  createdAt: new Date('2024-01-01').toISOString(),
};

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MediaListPage />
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

describe('MediaListPage', () => {
  it('renders an uploaded asset filename', async () => {
    useSessionStore.setState({ token: 'tok', currentSiteId: 'site-a' });
    vi.spyOn(api, 'fetchMedia').mockResolvedValue({ items: [ASSET] });
    renderPage();
    expect(await screen.findByText('logo.png')).toBeInTheDocument();
  });

  it('shows an empty state and does not call the API without a site', async () => {
    const spy = vi.spyOn(api, 'fetchMedia').mockResolvedValue({ items: [] });
    renderPage();
    expect(await screen.findByText(/请选择站点/)).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it('uploads a chosen file through the upload API', async () => {
    useSessionStore.setState({ token: 'tok', currentSiteId: 'site-a' });
    vi.spyOn(api, 'fetchMedia').mockResolvedValue({ items: [] });
    const uploadSpy = vi
      .spyOn(api, 'uploadMedia')
      .mockResolvedValue({ ...ASSET });
    renderPage();

    await screen.findByTestId('upload-button');
    const file = new File(['x'], 'pic.png', { type: 'image/png' });
    const input = document.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() =>
      expect(uploadSpy).toHaveBeenCalledWith('tok', 'site-a', file),
    );
  });

  it('renders a file icon (not an img) for non-image assets', async () => {
    useSessionStore.setState({ token: 'tok', currentSiteId: 'site-a' });
    const pdf: MediaAsset = {
      ...ASSET,
      id: 'm2',
      filename: 'doc.pdf',
      url: '/media/site-a/doc.pdf',
      mimeType: 'application/pdf',
    };
    vi.spyOn(api, 'fetchMedia').mockResolvedValue({ items: [pdf] });
    const { container } = renderPage();
    expect(await screen.findByText('doc.pdf')).toBeInTheDocument();
    // Non-image assets must not render an <img> cover.
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByTestId('copy-media')).toBeInTheDocument();
  });
});
