/**
 * OnboardingPage (Agent wizard) tests.
 *
 * Covers the empty state without a site, and the 3-step happy path: pick
 * capabilities → create the key inline (mocked) → see the plaintext key and a
 * copy-paste config. The create call is mocked at the api layer so no network
 * is hit.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OnboardingPage } from './OnboardingPage.js';
import { useSessionStore } from '../../store/session.js';
import * as keyApi from '../api-keys/api.js';

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <OnboardingPage />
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

describe('OnboardingPage wizard', () => {
  it('shows an empty state without a site', async () => {
    renderPage();
    expect(await screen.findByText(/请选择站点/)).toBeInTheDocument();
  });

  it('walks through capabilities → create key → config', async () => {
    useSessionStore.setState({ token: 'tok', currentSiteId: 'site-a' });
    const spy = vi.spyOn(keyApi, 'createApiKey').mockResolvedValue({
      key: 'ak_secret_123',
      id: 'k1',
      name: 'AI 助手',
      scope: ['read_content', 'create_draft', 'edit_draft', 'submit_review'],
      expiresAt: null,
    });

    renderPage();
    // Step 1 → 2
    fireEvent.click(await screen.findByTestId('wizard-next-1'));
    // Step 2: create the key
    fireEvent.click(await screen.findByTestId('wizard-create-key'));

    await waitFor(() => expect(spy).toHaveBeenCalled());
    // Step 3: plaintext key + config shown
    expect(await screen.findByTestId('wizard-created-key')).toHaveTextContent(
      'ak_secret_123',
    );
    expect(screen.getByTestId('wizard-config')).toHaveTextContent(
      'ak_secret_123',
    );
    expect(screen.getByTestId('wizard-config')).toHaveTextContent('/api/mcp');
  });
});
