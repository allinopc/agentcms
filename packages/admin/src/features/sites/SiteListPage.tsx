/**
 * Site management page.
 *
 * Lists every site the current admin can access and offers a modal to create a
 * new one (requires manage_sites server-side). Replaces the earlier dashboard
 * placeholder mounted at /sites. Slug must be url-safe; defaultLocale/timezone
 * fall back to backend defaults when left blank.
 */

import { useState } from 'react';
import {
  Card,
  Table,
  Tag,
  Button,
  Modal,
  Form,
  Input,
  Space,
  Typography,
  message,
} from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAccessibleSites } from '../../hooks/useAccessibleSites.js';
import { useSessionStore } from '../../store/session.js';
import {
  createSiteRequest,
  deleteSiteRequest,
  type Site,
} from '../../api/sites.js';
import { slugify } from '../../lib/slugify.js';

export function SiteListPage() {
  const { t } = useTranslation(['sites', 'common']);
  const token = useSessionStore((s) => s.token);
  const { data: sites, isLoading } = useAccessibleSites();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [slugEdited, setSlugEdited] = useState(false);
  const [form] = Form.useForm();

  // Auto-derive the slug from the name until the user edits the slug by hand.
  function onValuesChange(changed: Record<string, unknown>) {
    if ('slug' in changed) setSlugEdited(true);
    if ('name' in changed && !slugEdited) {
      form.setFieldValue('slug', slugify(String(changed.name ?? '')));
    }
  }

  const createSite = useMutation({
    mutationFn: (values: { name: string; slug: string }) =>
      createSiteRequest(token as string, values),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['accessible-sites'] });
      message.success(t('sites:created'));
      setOpen(false);
      form.resetFields();
    },
    onError: (err: unknown) =>
      message.error(
        err instanceof Error ? err.message : t('sites:createFailed'),
      ),
  });

  async function onCreate() {
    const values = await form.validateFields();
    createSite.mutate({ name: values.name, slug: values.slug });
  }

  // Delete flow: a confirm modal that requires retyping the site slug, mirroring
  // the server-side confirmSlug guard. State holds the target site + typed slug.
  const [delTarget, setDelTarget] = useState<Site | null>(null);
  const [delConfirm, setDelConfirm] = useState('');
  const deleteSite = useMutation({
    mutationFn: (site: Site) =>
      deleteSiteRequest(token as string, site.id, delConfirm.trim()),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['accessible-sites'] });
      message.success('站点已删除');
      setDelTarget(null);
      setDelConfirm('');
    },
    onError: (err: unknown) =>
      message.error(err instanceof Error ? err.message : '删除失败'),
  });

  const columns = [
    { title: t('common:name'), dataIndex: 'name', key: 'name' },
    {
      title: t('common:slug'),
      dataIndex: 'slug',
      key: 'slug',
      render: (slug: string) => <code>{slug}</code>,
    },
    {
      title: t('sites:domain'),
      dataIndex: 'domain',
      key: 'domain',
      render: (domain: string | null) => domain || '—',
    },
    {
      title: t('common:status'),
      dataIndex: 'status',
      key: 'status',
      render: (status: string) => <Tag>{status}</Tag>,
    },
    {
      title: t('common:actions'),
      key: 'actions',
      render: (_: unknown, site: Site) => (
        <Space>
          <Link
            to={`/sites/${site.id}/settings`}
            data-testid="site-settings-link"
          >
            {t('sites:settings.link')}
          </Link>
          <Button
            type="link"
            danger
            size="small"
            data-testid="delete-site"
            // The default seed site is the tenant fallback — not deletable.
            disabled={site.slug === 'default'}
            onClick={() => {
              setDelTarget(site);
              setDelConfirm('');
            }}
          >
            {t('common:delete')}
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <Card
      title={t('sites:title')}
      extra={
        <Button
          type="primary"
          data-testid="new-site-button"
          onClick={() => setOpen(true)}
        >
          {t('sites:newSite')}
        </Button>
      }
    >
      <Table<Site>
        rowKey="id"
        loading={isLoading}
        dataSource={sites ?? []}
        columns={columns}
        pagination={false}
      />

      <Modal
        title={t('sites:newSiteTitle')}
        open={open}
        onOk={onCreate}
        confirmLoading={createSite.isPending}
        onCancel={() => setOpen(false)}
        okText={t('common:save')}
      >
        <Form form={form} layout="vertical" onValuesChange={onValuesChange}>
          <Form.Item
            name="name"
            label={t('common:name')}
            rules={[{ required: true, message: t('sites:nameRequired') }]}
          >
            <Input data-testid="site-name-input" />
          </Form.Item>
          <Form.Item
            name="slug"
            label={t('sites:slugLabel')}
            tooltip={t('sites:slugTooltip')}
            extra={t('sites:slugExtra')}
            rules={[
              { required: true, message: t('sites:slugRequired') },
              {
                pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
                message: t('sites:slugPattern'),
              },
            ]}
          >
            <Input data-testid="site-slug-input" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="删除站点"
        open={delTarget !== null}
        okText={t('common:delete')}
        okButtonProps={{
          danger: true,
          // Require an exact slug match before the delete is allowed.
          disabled: delConfirm.trim() !== delTarget?.slug,
        }}
        confirmLoading={deleteSite.isPending}
        onOk={() => delTarget && deleteSite.mutate(delTarget)}
        onCancel={() => {
          setDelTarget(null);
          setDelConfirm('');
        }}
        cancelText={t('common:cancel')}
      >
        <Typography.Paragraph type="danger">
          此操作将<b>永久删除</b>站点「{delTarget?.name}」及其全部内容、订单、支付记录、前台用户与配置，<b>不可恢复</b>。
        </Typography.Paragraph>
        <Typography.Paragraph>
          请输入站点的网址别名 <code>{delTarget?.slug}</code> 以确认：
        </Typography.Paragraph>
        <Input
          value={delConfirm}
          onChange={(e) => setDelConfirm(e.target.value)}
          placeholder={delTarget?.slug}
          data-testid="delete-site-confirm"
        />
      </Modal>
    </Card>
  );
}
