/**
 * Content model list page.
 *
 * Shows the active site's models in an Ant Design table (name, slug, status,
 * updated time). When no site is selected, renders an empty state and does not
 * trigger the models query (handled by useContentModels' `enabled` guard).
 */

import {
  Table,
  Card,
  Empty,
  Button,
  Space,
  Switch,
  Popconfirm,
  message,
} from 'antd';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  useContentModels,
  useUpdateContentModel,
  useDeleteContentModel,
} from './useContentModels.js';
import { useSessionStore } from '../../store/session.js';
import type { ContentModel } from './api.js';

interface ColumnActions {
  onToggle: (model: ContentModel) => void;
  onDelete: (id: string) => void;
  toggling: boolean;
  deleting: boolean;
}

function buildColumns(
  t: TFunction<['contentModels', 'common']>,
  actions: ColumnActions,
) {
  return [
    {
      title: t('common:name'),
      dataIndex: 'name',
      key: 'name',
      render: (name: string) => <span data-testid="model-name">{name}</span>,
    },
    {
      title: t('common:slug'),
      dataIndex: 'slug',
      key: 'slug',
      render: (slug: string) => <code data-testid="model-slug">{slug}</code>,
    },
    {
      title: t('common:status'),
      dataIndex: 'enabled',
      key: 'enabled',
      render: (enabled: boolean, model: ContentModel) => (
        <Switch
          size="small"
          checked={enabled}
          loading={actions.toggling}
          onChange={() => actions.onToggle(model)}
          data-testid={`model-toggle-${model.slug}`}
        />
      ),
    },
    {
      title: t('common:updated'),
      dataIndex: 'updatedAt',
      key: 'updatedAt',
      render: (value: string) => new Date(value).toLocaleString(),
    },
    {
      title: t('common:actions'),
      key: 'actions',
      render: (_: unknown, model: ContentModel) => (
        <Space>
          <Link to={`/content-models/${model.id}/edit`}>
            <Button type="link" size="small" data-testid={`edit-model-${model.slug}`}>
              {t('common:edit')}
            </Button>
          </Link>
          <Popconfirm
            title={t('contentModels:deleteConfirm')}
            onConfirm={() => actions.onDelete(model.id)}
          >
            <Button
              type="link"
              danger
              size="small"
              loading={actions.deleting}
              data-testid={`delete-model-${model.slug}`}
            >
              {t('common:delete')}
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];
}

export function ContentModelListPage() {
  const { t } = useTranslation(['contentModels', 'common']);
  const currentSiteId = useSessionStore((s) => s.currentSiteId);
  const { data, isLoading } = useContentModels();
  const update = useUpdateContentModel();
  const del = useDeleteContentModel();

  if (!currentSiteId) {
    return (
      <Card title={t('contentModels:title')}>
        <Empty description={t('contentModels:selectSite')} />
      </Card>
    );
  }

  const onToggle = (model: ContentModel) =>
    update.mutate(
      { id: model.id, payload: { enabled: !model.enabled } },
      {
        onError: (e: unknown) =>
          message.error(
            e instanceof Error ? e.message : t('contentModels:updateFailed'),
          ),
      },
    );

  const onDelete = (id: string) =>
    del.mutate(id, {
      onSuccess: () => message.success(t('contentModels:deleted')),
      onError: (e: unknown) =>
        message.error(
          e instanceof Error ? e.message : t('contentModels:deleteFailed'),
        ),
    });

  return (
    <Card
      title={t('contentModels:title')}
      extra={
        <Link to="/content-models/new">
          <Button type="primary">{t('contentModels:newModel')}</Button>
        </Link>
      }
    >
      <Space direction="vertical" style={{ width: '100%' }}>
        <Table<ContentModel>
          rowKey="id"
          loading={isLoading}
          dataSource={data ?? []}
          columns={buildColumns(t, {
            onToggle,
            onDelete,
            toggling: update.isPending,
            deleting: del.isPending,
          })}
          pagination={false}
        />
      </Space>
    </Card>
  );
}
