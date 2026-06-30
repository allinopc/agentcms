/**
 * Application root.
 *
 * Wires the providers (TanStack Query + Ant Design) and the router. Routes are
 * nested under the AppLayout so every page shares the sidebar/top-bar chrome.
 * Page modules beyond the dashboard arrive in later milestones.
 */

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { AppLayout } from './components/AppLayout.js';
import { ErrorBoundary } from './components/ErrorBoundary.js';
import { LoginPage } from './features/auth/LoginPage.js';
import { RequireAuth } from './features/auth/RequireAuth.js';
import { DashboardPage } from './pages/DashboardPage.js';
import { ContentModelListPage } from './features/content-models/ContentModelListPage.js';
import { ContentModelCreatePage } from './features/content-models/ContentModelCreatePage.js';
import { ContentEntryListPage } from './features/content-entries/ContentEntryListPage.js';
import { ContentDraftCreatePage } from './features/content-entries/ContentDraftCreatePage.js';
import { ContentEntryDetailPage } from './features/content-entries/ContentEntryDetailPage.js';
import { UserListPage } from './features/users/UserListPage.js';
import { UserDetailPage } from './features/users/UserDetailPage.js';
import { MembershipPlanListPage } from './features/membership/MembershipPlanListPage.js';
import { OrderListPage } from './features/orders/OrderListPage.js';
import { OrderDetailPage } from './features/orders/OrderDetailPage.js';
import { PaymentSettingsPage } from './features/payments/PaymentSettingsPage.js';
import { MediaListPage } from './features/media/MediaListPage.js';
import { OnboardingPage } from './features/onboarding/OnboardingPage.js';
import { ApiKeysPage } from './features/api-keys/ApiKeysPage.js';
import { SiteListPage } from './features/sites/SiteListPage.js';
import { SiteSettingsPage } from './features/sites/SiteSettingsPage.js';
import { TaxonomyPage } from './features/taxonomy/TaxonomyPage.js';
import { OperationLogListPage } from './features/operation-logs/OperationLogListPage.js';
import { AdminUserListPage } from './features/admin-users/AdminUserListPage.js';
import { RoleListPage } from './features/admin-users/RoleListPage.js';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/',
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'content', element: <ContentEntryListPage /> },
          { path: 'content/new', element: <ContentDraftCreatePage /> },
          { path: 'content/:id', element: <ContentEntryDetailPage /> },
          { path: 'content-models', element: <ContentModelListPage /> },
          { path: 'content-models/new', element: <ContentModelCreatePage /> },
          {
            path: 'content-models/:id/edit',
            element: <ContentModelCreatePage />,
          },
          { path: 'taxonomy', element: <TaxonomyPage /> },
          { path: 'users', element: <UserListPage /> },
          { path: 'users/:id', element: <UserDetailPage /> },
          { path: 'membership-plans', element: <MembershipPlanListPage /> },
          { path: 'orders', element: <OrderListPage /> },
          { path: 'orders/:id', element: <OrderDetailPage /> },
          { path: 'payments', element: <PaymentSettingsPage /> },
          { path: 'media', element: <MediaListPage /> },
          { path: 'onboarding', element: <OnboardingPage /> },
          { path: 'sites', element: <SiteListPage /> },
          { path: 'sites/:id/settings', element: <SiteSettingsPage /> },
          { path: 'api-keys', element: <ApiKeysPage /> },
          { path: 'operation-logs', element: <OperationLogListPage /> },
          { path: 'admin-users', element: <AdminUserListPage /> },
          { path: 'roles', element: <RoleListPage /> },
        ],
      },
    ],
  },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ConfigProvider locale={zhCN}>
        <ErrorBoundary>
          <RouterProvider router={router} />
        </ErrorBoundary>
      </ConfigProvider>
    </QueryClientProvider>
  );
}
