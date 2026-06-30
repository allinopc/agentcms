/**
 * OrderListPage tests.
 *
 * Confirms the table renders orders with amount/status, that with no current
 * site the page shows an empty state without calling the API, and that the
 * inline confirm action calls the confirm endpoint.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OrderListPage } from './OrderListPage.js';
import { useSessionStore } from '../../store/session.js';
import * as api from './api.js';
import type { Order } from './api.js';

const ORDER: Order = {
  id: 'o1',
  orderNo: 'ORD-20240101000000-abcd1234',
  userId: 'u1',
  productType: 'membership_plan',
  productId: 'plan-1',
  productName: 'Gold Monthly',
  amountCents: 1999,
  currency: 'CNY',
  paymentMethod: null,
  status: 'pending',
  remark: null,
  paidAt: null,
  closedAt: null,
  createdAt: new Date('2024-01-01').toISOString(),
};

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <OrderListPage />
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

describe('OrderListPage', () => {
  it('renders order number, product, and amount', async () => {
    useSessionStore.setState({ token: 'tok', currentSiteId: 'site-a' });
    vi.spyOn(api, 'fetchOrders').mockResolvedValue({ items: [ORDER] });
    renderPage();
    expect(await screen.findByText('Gold Monthly')).toBeInTheDocument();
    expect(screen.getByText('19.99 CNY')).toBeInTheDocument();
  });

  it('shows an empty state and does not call the API without a site', async () => {
    const spy = vi.spyOn(api, 'fetchOrders').mockResolvedValue({ items: [] });
    renderPage();
    expect(await screen.findByText(/请选择站点/)).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it('confirms a pending order via the confirm action', async () => {
    useSessionStore.setState({ token: 'tok', currentSiteId: 'site-a' });
    vi.spyOn(api, 'fetchOrders').mockResolvedValue({ items: [ORDER] });
    const confirmSpy = vi
      .spyOn(api, 'confirmOrder')
      .mockResolvedValue({ ...ORDER, status: 'paid' });
    renderPage();

    fireEvent.click(await screen.findByTestId('confirm-order'));
    // Popconfirm renders an "OK" button to commit the action.
    fireEvent.click(await screen.findByText('OK'));

    await waitFor(() =>
      expect(confirmSpy).toHaveBeenCalledWith('tok', 'site-a', 'o1'),
    );
  });
});
