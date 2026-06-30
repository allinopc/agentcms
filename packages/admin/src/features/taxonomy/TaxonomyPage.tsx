/**
 * Taxonomy management page (categories + tags).
 *
 * Two side-by-side panels for the active site: categories and tags. Each lists
 * existing items with an inline add row (name auto-derives a slug) and a delete
 * confirm. Kept flat — category hierarchy (parentId) is a later enhancement.
 */

import { useState } from 'react';
import {
  Card,
  Empty,
  List,
  Input,
  Button,
  Space,
  Popconfirm,
  message,
} from 'antd';
import { useTranslation } from 'react-i18next';
import { useSessionStore } from '../../store/session.js';
import { slugify } from '../../lib/slugify.js';
import {
  useCategories,
  useTags,
  useCreateCategory,
  useDeleteCategory,
  useCreateTag,
  useDeleteTag,
} from './useTaxonomy.js';

export function TaxonomyPage() {
  const { t } = useTranslation(['taxonomy', 'common']);
  const currentSiteId = useSessionStore((s) => s.currentSiteId);
  const { data: categories, isLoading: catLoading } = useCategories();
  const { data: tags, isLoading: tagLoading } = useTags();
  const createCat = useCreateCategory();
  const delCat = useDeleteCategory();
  const createTag = useCreateTag();
  const delTag = useDeleteTag();
  const [catName, setCatName] = useState('');
  const [tagName, setTagName] = useState('');

  if (!currentSiteId) {
    return (
      <Card title={t('taxonomy:title')}>
        <Empty description={t('taxonomy:selectSite')} />
      </Card>
    );
  }

  function addCategory() {
    const name = catName.trim();
    if (!name) return;
    createCat.mutate(
      { name, slug: slugify(name) || `c-${crypto.randomUUID().slice(0, 8)}` },
      {
        onSuccess: () => setCatName(''),
        onError: (e: unknown) =>
          message.error(
            e instanceof Error ? e.message : t('taxonomy:addFailed'),
          ),
      },
    );
  }

  function addTag() {
    const name = tagName.trim();
    if (!name) return;
    createTag.mutate(
      { name, slug: slugify(name) || `t-${crypto.randomUUID().slice(0, 8)}` },
      {
        onSuccess: () => setTagName(''),
        onError: (e: unknown) =>
          message.error(
            e instanceof Error ? e.message : t('taxonomy:addFailed'),
          ),
      },
    );
  }

  return (
    <Space align="start" wrap size="large" style={{ width: '100%' }}>
      <Card title={t('taxonomy:categories')} style={{ width: 360 }}>
        <Space.Compact style={{ width: '100%', marginBottom: 12 }}>
          <Input
            placeholder={t('taxonomy:newCategoryPlaceholder')}
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            onPressEnter={addCategory}
            data-testid="new-category-input"
          />
          <Button
            type="primary"
            onClick={addCategory}
            loading={createCat.isPending}
            data-testid="add-category"
          >
            {t('common:add')}
          </Button>
        </Space.Compact>
        <List
          loading={catLoading}
          locale={{ emptyText: t('taxonomy:noCategories') }}
          dataSource={categories ?? []}
          renderItem={(c) => (
            <List.Item
              actions={[
                <Popconfirm
                  key="del"
                  title={t('taxonomy:deleteConfirm')}
                  onConfirm={() => delCat.mutate(c.id)}
                >
                  <Button type="link" danger size="small">
                    {t('common:delete')}
                  </Button>
                </Popconfirm>,
              ]}
            >
              <span data-testid="category-name">{c.name}</span>{' '}
              <code style={{ color: '#999' }}>{c.slug}</code>
            </List.Item>
          )}
        />
      </Card>

      <Card title={t('taxonomy:tags')} style={{ width: 360 }}>
        <Space.Compact style={{ width: '100%', marginBottom: 12 }}>
          <Input
            placeholder={t('taxonomy:newTagPlaceholder')}
            value={tagName}
            onChange={(e) => setTagName(e.target.value)}
            onPressEnter={addTag}
            data-testid="new-tag-input"
          />
          <Button
            type="primary"
            onClick={addTag}
            loading={createTag.isPending}
            data-testid="add-tag"
          >
            {t('common:add')}
          </Button>
        </Space.Compact>
        <List
          loading={tagLoading}
          locale={{ emptyText: t('taxonomy:noTags') }}
          dataSource={tags ?? []}
          renderItem={(tag) => (
            <List.Item
              actions={[
                <Popconfirm
                  key="del"
                  title={t('taxonomy:deleteConfirm')}
                  onConfirm={() => delTag.mutate(tag.id)}
                >
                  <Button type="link" danger size="small">
                    {t('common:delete')}
                  </Button>
                </Popconfirm>,
              ]}
            >
              <span data-testid="tag-name">{tag.name}</span>{' '}
              <code style={{ color: '#999' }}>{tag.slug}</code>
            </List.Item>
          )}
        />
      </Card>
    </Space>
  );
}
