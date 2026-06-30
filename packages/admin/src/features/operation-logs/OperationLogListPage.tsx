/**
 * Operation-log (audit trail) viewer.
 *
 * Read-only, plain-language view of significant actions on the active site.
 * Authors/admins can filter by action, who did it, and outcome, then page
 * through results. Action keys are mapped to friendly Chinese labels; unknown
 * keys fall back to the raw key so new actions still render.
 */

import { Table, Tag, Card, Empty, Select, Space } from 'antd';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSessionStore } from '../../store/session.js';
import { useOperationLogs } from './useOperationLogs.js';
import type { OperationLog } from './api.js';

const PAGE_SIZE = 20;

/** Known action keys, kept in sync with backend opLog.record call sites. */
const ACTION_KEYS = [
  'content.create_draft',
  'content.update_draft',
  'content.submit_review',
  'content.publish',
  'api_key.create',
  'api_key.disable',
  'membership.grant',
  'membership.cancel',
  'order.confirm',
  'order.close',
] as const;

export function OperationLogListPage() {
  const { t } = useTranslation(['operationLogs', 'common']);
  const currentSiteId = useSessionStore((s) => s.currentSiteId);
  const [action, setAction] = useState('');
  const [actorType, setActorType] = useState('');
  const [result, setResult] = useState('');
  const [page, setPage] = useState(1);

  const { data, isLoading, isFetching } = useOperationLogs({
    action: action || undefined,
    actorType: actorType || undefined,
    result: result || undefined,
    page,
    pageSize: PAGE_SIZE,
  });

  if (!currentSiteId) {
    return (
      <Card title={t('operationLogs:title')}>
        <Empty description={t('operationLogs:selectSite')} />
      </Card>
    );
  }

  const actionOptions = [
    { value: '', label: t('operationLogs:allActions') },
    ...ACTION_KEYS.map((key) => ({
      value: key,
      label: t(`operationLogs:action.${key}` as const, { defaultValue: key }),
    })),
  ];
  const actorOptions = [
    { value: '', label: t('operationLogs:allActors') },
    { value: 'admin', label: t('operationLogs:actor_admin') },
    { value: 'frontend_user', label: t('operationLogs:actor_frontend_user') },
    { value: 'agent', label: t('operationLogs:actor_agent') },
  ];
  const resultOptions = [
    { value: '', label: t('operationLogs:allResults') },
    { value: 'success', label: t('operationLogs:resultSuccess') },
    { value: 'failure', label: t('operationLogs:resultFailure') },
  ];

  function onFilter(setter: (v: string) => void) {
    return (v: string) => {
      setter(v);
      setPage(1);
    };
  }

  const columns = [
    {
      title: t('operationLogs:time'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (iso: string) => new Date(iso).toLocaleString(),
    },
    {
      title: t('operationLogs:actionColumn'),
      dataIndex: 'action',
      key: 'action',
      render: (key: string) =>
        t(`operationLogs:action.${key}` as const, { defaultValue: key }),
    },
    {
      title: t('operationLogs:actor'),
      dataIndex: 'actorType',
      key: 'actorType',
      render: (type: string) =>
        t(`operationLogs:actor_${type}` as const, { defaultValue: type }),
    },
    {
      title: t('operationLogs:resultColumn'),
      dataIndex: 'result',
      key: 'result',
      render: (r: string) => (
        <Tag color={r === 'success' ? 'green' : 'red'}>
          {r === 'success'
            ? t('operationLogs:resultSuccess')
            : t('operationLogs:resultFailure')}
        </Tag>
      ),
    },
  ];

  return (
    <Card
      title={t('operationLogs:title')}
      extra={
        <Space wrap>
          <Select
            value={action}
            onChange={onFilter(setAction)}
            options={actionOptions}
            style={{ width: 200 }}
            data-testid="log-action-filter"
          />
          <Select
            value={actorType}
            onChange={onFilter(setActorType)}
            options={actorOptions}
            style={{ width: 130 }}
            data-testid="log-actor-filter"
          />
          <Select
            value={result}
            onChange={onFilter(setResult)}
            options={resultOptions}
            style={{ width: 110 }}
            data-testid="log-result-filter"
          />
        </Space>
      }
    >
      <Table<OperationLog>
        rowKey="id"
        loading={isLoading || isFetching}
        dataSource={data?.items ?? []}
        columns={columns}
        pagination={{
          current: page,
          pageSize: PAGE_SIZE,
          total: data?.total ?? 0,
          onChange: setPage,
          showSizeChanger: false,
        }}
      />
    </Card>
  );
}
