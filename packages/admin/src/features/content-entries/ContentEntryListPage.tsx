/**
 * Content entry list page.
 *
 * Shows the active site's entries in a table (title, slug, status, review
 * status, updated time). When no site is selected, renders an empty state and
 * does not trigger the query (handled by the hook's `enabled` guard).
 */

import { useState } from 'react';
import { Table, Tag, Card, Empty, Button, Space, Input } from 'antd';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useContentEntries } from './useContentEntries.js';
import { useSessionStore } from '../../store/session.js';
import {
  CONTENT_STATUS,
  REVIEW_STATUS,
  statusMeta,
} from '../../lib/statusLabels.js';
import type { ContentEntry } from './api.js';

/** Illustrated empty state with a single primary CTA. */
function EmptyContent({ label }: { label: string }) {
  return (
    <Empty
      image={Empty.PRESENTED_IMAGE_SIMPLE}
      description={label}
      data-testid="content-empty"
    >
      <Link to="/content/new">
        <Button type="primary">{label}</Button>
      </Link>
    </Empty>
  );
}

function buildColumns(t: TFunction<['content', 'common']>) {
  return [
    {
      title: t('content:colTitle'),
      dataIndex: 'title',
      key: 'title',
      render: (title: string, record: ContentEntry) => (
        <Link to={`/content/${record.id}`} data-testid="entry-title">
          {title}
        </Link>
      ),
    },
    {
      title: t('common:slug'),
      dataIndex: 'slug',
      key: 'slug',
      render: (slug: string) => <code>{slug}</code>,
    },
    {
      title: t('common:status'),
      dataIndex: 'status',
      key: 'status',
      render: (status: string) => {
        const meta = statusMeta(CONTENT_STATUS, status);
        return (
          <Tag color={meta.color} data-testid="entry-status">
            {meta.label}
          </Tag>
        );
      },
    },
    {
      title: t('content:colReview'),
      dataIndex: 'reviewStatus',
      key: 'reviewStatus',
      render: (reviewStatus: string) => {
        const meta = statusMeta(REVIEW_STATUS, reviewStatus);
        return (
          <Tag color={meta.color} data-testid="entry-review-status">
            {meta.label}
          </Tag>
        );
      },
    },
    {
      title: t('common:updated'),
      dataIndex: 'updatedAt',
      key: 'updatedAt',
      render: (value: string) => new Date(value).toLocaleString(),
    },
  ];
}

export function ContentEntryListPage() {
  const { t } = useTranslation(['content', 'common']);
  const currentSiteId = useSessionStore((s) => s.currentSiteId);
  const { data, isLoading } = useContentEntries();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  if (!currentSiteId) {
    return (
      <Card title={t('content:title')}>
        <Empty description={t('content:selectSite')} />
      </Card>
    );
  }

  const kw = search.trim().toLowerCase();
  const rows = (data ?? []).filter((e) => {
    if (statusFilter && e.status !== statusFilter) return false;
    if (kw && !`${e.title} ${e.slug}`.toLowerCase().includes(kw)) return false;
    return true;
  });

  return (
    <Card
      title={t('content:title')}
      extra={
        <Link to="/content/new">
          <Button type="primary">{t('content:newContent')}</Button>
        </Link>
      }
    >
      <Space direction="vertical" style={{ width: '100%' }}>
        <Space wrap>
          <Input.Search
            placeholder={t('content:searchPlaceholder')}
            allowClear
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: 280 }}
            data-testid="content-search"
          />
          <select
            aria-label={t('content:filterByStatus')}
            data-testid="content-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">{t('content:allStatuses')}</option>
            <option value="draft">{statusMeta(CONTENT_STATUS, 'draft').label}</option>
            <option value="published">
              {statusMeta(CONTENT_STATUS, 'published').label}
            </option>
          </select>
        </Space>
        <Table<ContentEntry>
          rowKey="id"
          loading={isLoading}
          dataSource={rows}
          columns={buildColumns(t)}
          pagination={{ pageSize: 20, hideOnSinglePage: true }}
          locale={{
            emptyText: <EmptyContent label={t('content:emptyCta')} />,
          }}
        />
      </Space>
    </Card>
  );
}
