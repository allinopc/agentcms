/**
 * Membership plan management page.
 *
 * Lists the active site's membership plans and offers a modal form to create a
 * new plan and toggle an existing plan's enabled state. Plan type is fixed at
 * creation (it determines validity duration and must not change retroactively).
 */

import { useState } from 'react';
import {
  Table,
  Tag,
  Card,
  Empty,
  Button,
  Space,
  Modal,
  Form,
  Input,
  InputNumber,
  Select,
  Switch,
  Popconfirm,
  message,
} from 'antd';
import { useTranslation } from 'react-i18next';
import { useSessionStore } from '../../store/session.js';
import {
  useMembershipPlans,
  useCreateMembershipPlan,
  useUpdateMembershipPlan,
  useDeleteMembershipPlan,
} from './useMembership.js';
import { PLAN_TYPE, statusMeta } from '../../lib/statusLabels.js';
import type { MembershipPlan } from './api.js';

function formatPrice(cents: number): string {
  return `¥${(cents / 100).toFixed(2)}`;
}

export function MembershipPlanListPage() {
  const { t } = useTranslation(['membership', 'common']);
  const currentSiteId = useSessionStore((s) => s.currentSiteId);
  const { data, isLoading } = useMembershipPlans();
  const createPlan = useCreateMembershipPlan();
  const updatePlan = useUpdateMembershipPlan();
  const delPlan = useDeleteMembershipPlan();
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();
  const [editPlan, setEditPlan] = useState<MembershipPlan | null>(null);
  const [editForm] = Form.useForm();

  const planTypes = [
    { value: 'free', label: t('membership:typeFree') },
    { value: 'monthly', label: t('membership:typeMonthly') },
    { value: 'yearly', label: t('membership:typeYearly') },
    { value: 'permanent', label: t('membership:typePermanent') },
  ];

  if (!currentSiteId) {
    return (
      <Card title={t('membership:title')}>
        <Empty description={t('membership:selectSite')} />
      </Card>
    );
  }

  async function onCreate() {
    const values = await form.validateFields();
    createPlan.mutate(
      {
        name: values.name,
        slug: values.slug,
        type: values.type,
        priceCents: Math.round((values.price ?? 0) * 100),
        description: values.description || null,
        benefits: values.benefits || null,
      },
      {
        onSuccess: () => {
          message.success(t('membership:planCreated'));
          setOpen(false);
          form.resetFields();
        },
        onError: (err: unknown) => {
          message.error(
            err instanceof Error ? err.message : t('membership:createFailed'),
          );
        },
      },
    );
  }

  function openEdit(plan: MembershipPlan) {
    setEditPlan(plan);
    editForm.setFieldsValue({
      name: plan.name,
      price: plan.priceCents / 100,
      description: plan.description ?? '',
      benefits: plan.benefits ?? '',
      enabled: plan.enabled,
    });
  }

  async function onSaveEdit() {
    if (!editPlan) return;
    const values = await editForm.validateFields();
    updatePlan.mutate(
      {
        planId: editPlan.id,
        input: {
          name: values.name,
          priceCents: Math.round((values.price ?? 0) * 100),
          description: values.description || null,
          benefits: values.benefits || null,
          enabled: values.enabled,
        },
      },
      {
        onSuccess: () => {
          message.success(t('membership:planUpdated'));
          setEditPlan(null);
        },
        onError: (err: unknown) =>
          message.error(
            err instanceof Error ? err.message : t('membership:updateFailed'),
          ),
      },
    );
  }

  const columns = [
    {
      title: t('common:name'),
      dataIndex: 'name',
      key: 'name',
      render: (name: string) => <span data-testid="plan-name">{name}</span>,
    },
    {
      title: t('common:slug'),
      dataIndex: 'slug',
      key: 'slug',
      render: (slug: string) => <code>{slug}</code>,
    },
    {
      title: t('common:type'),
      dataIndex: 'type',
      key: 'type',
      render: (type: string) => {
        const meta = statusMeta(PLAN_TYPE, type);
        return <Tag color={meta.color}>{meta.label}</Tag>;
      },
    },
    {
      title: t('membership:price'),
      dataIndex: 'priceCents',
      key: 'priceCents',
      render: (cents: number) => formatPrice(cents),
    },
    {
      title: t('common:status'),
      dataIndex: 'enabled',
      key: 'enabled',
      render: (enabled: boolean, plan: MembershipPlan) => (
        <Switch
          checked={enabled}
          data-testid="plan-enabled-toggle"
          onChange={(checked) =>
            updatePlan.mutate({ planId: plan.id, input: { enabled: checked } })
          }
        />
      ),
    },
    {
      title: t('common:actions'),
      key: 'actions',
      render: (_: unknown, plan: MembershipPlan) => (
        <Space>
          <Button
            size="small"
            data-testid="edit-plan"
            onClick={() => openEdit(plan)}
          >
            {t('common:edit')}
          </Button>
          <Popconfirm
            title="删除套餐"
            description="确定删除？若已有会员使用该套餐将无法删除。"
            okText={t('common:delete')}
            cancelText={t('common:cancel')}
            onConfirm={() =>
              delPlan.mutate(plan.id, {
                onSuccess: () => message.success('套餐已删除'),
                onError: (e: unknown) =>
                  message.error(
                    e instanceof Error ? e.message : '删除失败',
                  ),
              })
            }
          >
            <Button size="small" danger data-testid="delete-plan">
              {t('common:delete')}
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Card
      title={t('membership:title')}
      extra={
        <Button
          type="primary"
          data-testid="new-plan-button"
          onClick={() => setOpen(true)}
        >
          {t('membership:newPlan')}
        </Button>
      }
    >
      <Space direction="vertical" style={{ width: '100%' }}>
        <Table<MembershipPlan>
          rowKey="id"
          loading={isLoading}
          dataSource={data?.items ?? []}
          columns={columns}
          pagination={false}
        />
      </Space>

      <Modal
        title={t('membership:newPlanTitle')}
        open={open}
        onOk={onCreate}
        confirmLoading={createPlan.isPending}
        onCancel={() => setOpen(false)}
        okText={t('membership:create')}
      >
        <Form form={form} layout="vertical" initialValues={{ type: 'monthly' }}>
          <Form.Item
            name="name"
            label={t('membership:nameLabel')}
            rules={[{ required: true, message: t('membership:nameRequired') }]}
          >
            <Input data-testid="plan-name-input" />
          </Form.Item>
          <Form.Item
            name="slug"
            label={t('common:slug')}
            rules={[
              { required: true, message: t('membership:slugRequired') },
              {
                pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
                message: t('membership:slugPattern'),
              },
            ]}
          >
            <Input data-testid="plan-slug-input" />
          </Form.Item>
          <Form.Item
            name="type"
            label={t('common:type')}
            rules={[{ required: true }]}
          >
            <Select options={planTypes} data-testid="plan-type-select" />
          </Form.Item>
          <Form.Item name="price" label={t('membership:priceUsd')}>
            <InputNumber min={0} step={0.01} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="description" label={t('membership:description')}>
            <Input.TextArea rows={2} />
          </Form.Item>
          <Form.Item name="benefits" label={t('membership:benefits')}>
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={t('membership:editTitle')}
        open={editPlan !== null}
        onOk={onSaveEdit}
        confirmLoading={updatePlan.isPending}
        onCancel={() => setEditPlan(null)}
        okText={t('common:save')}
      >
        <Form form={editForm} layout="vertical">
          <Form.Item
            name="name"
            label={t('membership:nameLabel')}
            rules={[{ required: true, message: t('membership:nameRequired') }]}
          >
            <Input data-testid="edit-plan-name" />
          </Form.Item>
          <Form.Item name="price" label={t('membership:priceUsd')}>
            <InputNumber min={0} step={0.01} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="description" label={t('membership:description')}>
            <Input.TextArea rows={2} />
          </Form.Item>
          <Form.Item name="benefits" label={t('membership:benefits')}>
            <Input.TextArea rows={2} />
          </Form.Item>
          <Form.Item
            name="enabled"
            label={t('common:status')}
            valuePropName="checked"
          >
            <Switch />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
