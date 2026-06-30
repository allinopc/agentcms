/**
 * Site-user list page.
 *
 * Shows the active site's end users in a table (nickname, email, phone, status,
 * registered time) with enable/disable actions. When no site is selected,
 * renders an empty state and does not trigger the query (the hook's `enabled`
 * guard). A status filter and keyword search narrow the list.
 */

import { useState } from 'react';
import {
  Table,
  Tag,
  Card,
  Empty,
  Button,
  Space,
  Input,
  Popconfirm,
} from 'antd';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useFrontendUsers, useSetUserStatus } from './useUsers.js';
import { useSessionStore } from '../../store/session.js';
import { USER_STATUS, statusMeta } from '../../lib/statusLabels.js';
import type { FrontendUser } from './api.js';

function buildColumns(
  t: TFunction<['users', 'common']>,
  onToggle: (userId: string, disable: boolean) => void,
) {
  return [
    {
      title: t('users:nickname'),
      dataIndex: 'nickname',
      key: 'nickname',
      render: (nickname: string | null, row: FrontendUser) => (
        <Link to={`/users/${row.id}`} data-testid="user-nickname">
          {nickname || t('users:noNickname')}
        </Link>
      ),
    },
    {
      title: t('users:email'),
      dataIndex: 'email',
      key: 'email',
      render: (email: string | null) => email ?? '—',
    },
    {
      title: t('users:phone'),
      dataIndex: 'phone',
      key: 'phone',
      render: (phone: string | null) => phone ?? '—',
    },
    {
      title: t('common:status'),
      dataIndex: 'status',
      key: 'status',
      render: (value: string) => {
        const meta = statusMeta(USER_STATUS, value);
        return (
          <Tag color={meta.color} data-testid="user-status">
            {meta.label}
          </Tag>
        );
      },
    },
    {
      title: t('users:registered'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (value: string) => new Date(value).toLocaleString(),
    },
    {
      title: t('common:actions'),
      key: 'actions',
      render: (_: unknown, row: FrontendUser) => {
        const disable = row.status !== 'disabled';
        return (
          <Popconfirm
            title={disable ? t('users:disablePrompt') : t('users:enablePrompt')}
            onConfirm={() => onToggle(row.id, disable)}
            okText={t('common:yes')}
            cancelText={t('common:no')}
          >
            <Button
              size="small"
              danger={disable}
              data-testid="user-toggle-status"
            >
              {disable ? t('common:disable') : t('common:enable')}
            </Button>
          </Popconfirm>
        );
      },
    },
  ];
}

export function UserListPage() {
  const { t } = useTranslation(['users', 'common']);
  const currentSiteId = useSessionStore((s) => s.currentSiteId);
  const [status, setStatus] = useState<string>('');
  const [q, setQ] = useState<string>('');
  const { data, isLoading } = useFrontendUsers({
    status: status || undefined,
    q: q || undefined,
  });
  const setUserStatus = useSetUserStatus();

  if (!currentSiteId) {
    return (
      <Card title={t('users:title')}>
        <Empty description={t('users:selectSite')} />
      </Card>
    );
  }

  const columns = buildColumns(t, (userId, disable) =>
    setUserStatus.mutate({ userId, disable }),
  );

  return (
    <Card title={t('users:title')}>
      <Space direction="vertical" style={{ width: '100%' }} size="middle">
        <Space wrap>
          <Input.Search
            placeholder={t('users:searchPlaceholder')}
            allowClear
            onSearch={(value) => setQ(value.trim())}
            style={{ width: 320 }}
            data-testid="user-search"
          />
          <select
            aria-label={t('users:filterByStatus')}
            data-testid="user-status-filter"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">{t('users:allStatuses')}</option>
            <option value="active">{t('users:statusActive')}</option>
            <option value="disabled">{t('users:statusDisabled')}</option>
            <option value="pending_verification">
              {t('users:statusPending')}
            </option>
          </select>
        </Space>
        <Table<FrontendUser>
          rowKey="id"
          loading={isLoading}
          dataSource={data?.items ?? []}
          columns={columns}
          pagination={false}
        />
      </Space>
    </Card>
  );
}
