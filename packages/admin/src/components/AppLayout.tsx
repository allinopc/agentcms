/**
 * Admin application layout.
 *
 * Standard back-office chrome: a left sidebar navigation, a top bar containing
 * the current-site switcher, and a content region that renders the active route
 * via React Router's <Outlet />.
 */

import { Layout, Menu, Button, Alert } from 'antd';
import {
  FileTextOutlined,
  AppstoreOutlined,
  KeyOutlined,
  TeamOutlined,
  CrownOutlined,
  ShoppingOutlined,
  PictureOutlined,
  PayCircleOutlined,
  ApiOutlined,
  TagsOutlined,
  HistoryOutlined,
  SafetyOutlined,
  SolutionOutlined,
  LogoutOutlined,
} from '@ant-design/icons';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { AdminPermission } from '@agentcms/shared';
import { SiteSwitcher } from './SiteSwitcher.js';
import { useSessionStore } from '../store/session.js';
import { logoutRequest } from '../api/auth.js';

const { Header, Sider, Content } = Layout;

function buildNavItems(t: TFunction<'nav'>, canManageAdmins: boolean) {
  return [
    {
      type: 'group' as const,
      label: t('groupContent'),
      children: [
        {
          key: '/content',
          icon: <FileTextOutlined />,
          label: <Link to="/content">{t('content')}</Link>,
        },
        {
          key: '/content-models',
          icon: <AppstoreOutlined />,
          label: <Link to="/content-models">{t('contentModels')}</Link>,
        },
        {
          key: '/taxonomy',
          icon: <TagsOutlined />,
          label: <Link to="/taxonomy">{t('taxonomy')}</Link>,
        },
        {
          key: '/media',
          icon: <PictureOutlined />,
          label: <Link to="/media">{t('media')}</Link>,
        },
      ],
    },
    {
      type: 'group' as const,
      label: t('groupUsers'),
      children: [
        {
          key: '/users',
          icon: <TeamOutlined />,
          label: <Link to="/users">{t('users')}</Link>,
        },
        {
          key: '/membership-plans',
          icon: <CrownOutlined />,
          label: <Link to="/membership-plans">{t('membershipPlans')}</Link>,
        },
        {
          key: '/orders',
          icon: <ShoppingOutlined />,
          label: <Link to="/orders">{t('orders')}</Link>,
        },
        {
          key: '/payments',
          icon: <PayCircleOutlined />,
          label: <Link to="/payments">{t('payments')}</Link>,
        },
      ],
    },
    {
      type: 'group' as const,
      label: t('groupSettings'),
      children: [
        {
          key: '/onboarding',
          icon: <ApiOutlined />,
          label: <Link to="/onboarding">{t('onboarding')}</Link>,
        },
        {
          key: '/api-keys',
          icon: <KeyOutlined />,
          label: <Link to="/api-keys">{t('apiKeys')}</Link>,
        },
        {
          key: '/operation-logs',
          icon: <HistoryOutlined />,
          label: <Link to="/operation-logs">{t('operationLogs')}</Link>,
        },
        {
          key: '/sites',
          icon: <AppstoreOutlined />,
          label: <Link to="/sites">{t('sites')}</Link>,
        },
        ...(canManageAdmins
          ? [
              {
                key: '/admin-users',
                icon: <SolutionOutlined />,
                label: <Link to="/admin-users">{t('adminUsers')}</Link>,
              },
              {
                key: '/roles',
                icon: <SafetyOutlined />,
                label: <Link to="/roles">{t('roles')}</Link>,
              },
            ]
          : []),
      ],
    },
  ];
}

/** Flattens nav groups to leaf items (for selected-key matching). */
function flattenNav(
  items: ReturnType<typeof buildNavItems>,
): Array<{ key: string }> {
  return items.flatMap((g) => g.children);
}

export function AppLayout() {
  const { t } = useTranslation(['nav', 'common']);
  const location = useLocation();
  const navigate = useNavigate();
  const token = useSessionStore((s) => s.token);
  const clear = useSessionStore((s) => s.clear);
  const currentSiteId = useSessionStore((s) => s.currentSiteId);
  const permissions = useSessionStore((s) => s.permissions);
  const canManageAdmins = permissions.includes(
    AdminPermission.ManageAdminUsers,
  );
  const navItems = buildNavItems(t, canManageAdmins);

  async function onLogout() {
    // Best-effort server revoke; clear local session regardless of the result.
    try {
      if (token) await logoutRequest(token);
    } catch {
      // Ignore — a revoke failure must not trap the user in the app.
    }
    clear();
    navigate('/login', { replace: true });
  }

  // Longest matching prefix wins so "/content-models" doesn't resolve to
  // "/content".
  const selectedKey =
    flattenNav(navItems)
      .sort((a, b) => b.key.length - a.key.length)
      .find((item) => location.pathname.startsWith(item.key))?.key ??
    '/content';

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider breakpoint="lg" collapsible data-testid="app-sidebar">
        <div
          style={{ color: '#fff', padding: 16, fontWeight: 600 }}
          data-testid="app-brand"
        >
          AgentCMS
        </div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[selectedKey]}
          items={navItems}
        />
      </Sider>
      <Layout>
        <Header
          data-testid="app-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            background: '#fff',
            paddingInline: 16,
            gap: 12,
          }}
        >
          <span data-testid="site-switcher-region">
            <SiteSwitcher />
          </span>
          <Button
            icon={<LogoutOutlined />}
            onClick={onLogout}
            data-testid="logout-button"
          >
            {t('common:signOut')}
          </Button>
        </Header>
        <Content style={{ margin: 16 }} data-testid="app-content">
          {!currentSiteId && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 16 }}
              message={t('common:noSiteSelected')}
              data-testid="no-site-banner"
            />
          )}
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}
