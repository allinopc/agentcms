/**
 * UserListPage tests.
 *
 * Confirms the table renders site users with their status tag, that with no
 * current site the page shows an empty state without calling the API, and that
 * the disable action triggers the status mutation.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UserListPage } from './UserListPage.js';
import { useSessionStore } from '../../store/session.js';
import * as api from './api.js';
import type { ListUsersResponse } from './api.js';

const RESPONSE: ListUsersResponse = {
  items: [
    {
      id: 'u1',
      email: 'alice@example.com',
      phone: null,
      username: 'alice',
      nickname: 'Alice',
      avatar: null,
      status: 'active',
      lastLoginAt: null,
      createdAt: new Date('2024-01-01').toISOString(),
    },
  ],
  total: 1,
  page: 1,
  pageSize: 20,
};

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <UserListPage />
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

describe('UserListPage', () => {
  it('renders user nickname and status', async () => {
    useSessionStore.setState({ token: 'tok', currentSiteId: 'site-a' });
    vi.spyOn(api, 'fetchFrontendUsers').mockResolvedValue(RESPONSE);
    renderPage();
    expect(await screen.findByText('Alice')).toBeInTheDocument();
    expect(screen.getByTestId('user-status')).toHaveTextContent('正常');
  });

  it('shows an empty state and does not call the API without a site', async () => {
    const spy = vi.spyOn(api, 'fetchFrontendUsers').mockResolvedValue(RESPONSE);
    renderPage();
    expect(await screen.findByText(/请选择站点/)).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it('disables a user via the action', async () => {
    useSessionStore.setState({ token: 'tok', currentSiteId: 'site-a' });
    vi.spyOn(api, 'fetchFrontendUsers').mockResolvedValue(RESPONSE);
    const disableSpy = vi
      .spyOn(api, 'disableFrontendUser')
      .mockResolvedValue({ ...RESPONSE.items[0]!, status: 'disabled' });
    renderPage();

    fireEvent.click(await screen.findByTestId('user-toggle-status'));
    // Confirm the Popconfirm.
    fireEvent.click(await screen.findByText('是'));

    await waitFor(() =>
      expect(disableSpy).toHaveBeenCalledWith('tok', 'site-a', 'u1'),
    );
  });
});
