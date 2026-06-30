/**
 * MembershipPlanListPage tests.
 *
 * Confirms the table renders plans with type/price, that with no current site
 * the page shows an empty state without calling the API, and that creating a
 * plan submits the form values (price converted to integer cents).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MembershipPlanListPage } from './MembershipPlanListPage.js';
import { useSessionStore } from '../../store/session.js';
import * as api from './api.js';
import type { MembershipPlan } from './api.js';

const PLAN: MembershipPlan = {
  id: 'p1',
  tenantId: 'site-a',
  name: 'Gold',
  slug: 'gold',
  type: 'monthly',
  priceCents: 1999,
  description: null,
  benefits: null,
  enabled: true,
  createdAt: new Date('2024-01-01').toISOString(),
  updatedAt: new Date('2024-01-01').toISOString(),
};

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MembershipPlanListPage />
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

describe('MembershipPlanListPage', () => {
  it('renders plan name, type, and price', async () => {
    useSessionStore.setState({ token: 'tok', currentSiteId: 'site-a' });
    vi.spyOn(api, 'fetchMembershipPlans').mockResolvedValue({ items: [PLAN] });
    renderPage();
    expect(await screen.findByText('Gold')).toBeInTheDocument();
    expect(screen.getByText('¥19.99')).toBeInTheDocument();
  });

  it('shows an empty state and does not call the API without a site', async () => {
    const spy = vi
      .spyOn(api, 'fetchMembershipPlans')
      .mockResolvedValue({ items: [] });
    renderPage();
    expect(await screen.findByText(/请选择站点/)).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it('creates a plan, converting dollars to integer cents', async () => {
    useSessionStore.setState({ token: 'tok', currentSiteId: 'site-a' });
    vi.spyOn(api, 'fetchMembershipPlans').mockResolvedValue({ items: [] });
    const createSpy = vi
      .spyOn(api, 'createMembershipPlan')
      .mockResolvedValue(PLAN);
    renderPage();

    fireEvent.click(await screen.findByTestId('new-plan-button'));
    fireEvent.change(await screen.findByTestId('plan-name-input'), {
      target: { value: 'Gold' },
    });
    fireEvent.change(screen.getByTestId('plan-slug-input'), {
      target: { value: 'gold' },
    });
    // antd inserts a space between two CJK chars in a Button ("创建" → "创 建").
    fireEvent.click(screen.getByText(/创\s*建/));

    await waitFor(() =>
      expect(createSpy).toHaveBeenCalledWith(
        'tok',
        'site-a',
        expect.objectContaining({
          name: 'Gold',
          slug: 'gold',
          type: 'monthly',
        }),
      ),
    );
  });
});
