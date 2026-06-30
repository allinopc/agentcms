/**
 * Admin-user management page (RBAC, P2.5).
 *
 * Lists backend admin users, lets a privileged admin create new ones, toggle
 * status (enable/disable), and edit their role set. Requires manage_admin_users
 * server-side; the nav item is hidden for admins who lack it.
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
  Select,
  Space,
  Popconfirm,
  message,
} from 'antd';
import { useTranslation } from 'react-i18next';
import {
  useAdminUsers,
  useRoles,
  useCreateAdminUser,
  useUpdateAdminUser,
  useSetAdminUserRoles,
} from './useAdminUsers.js';
import type { AdminUser } from './api.js';

function RoleEditor({ user, roleOptions }: { user: AdminUser; roleOptions: { value: string; label: string }[] }) {
  const { t } = useTranslation(['adminUsers', 'common']);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const setRoles = useSetAdminUserRoles(user.id);

  function start() {
    setSelected(user.roles.map((r) => r.id));
    setOpen(true);
  }

  return (
    <>
      <Button size="small" data-testid="edit-roles-btn" onClick={start}>
        {t('adminUsers:editRoles')}
      </Button>
      <Modal
        title={t('adminUsers:editRolesFor', { email: user.email })}
        open={open}
        confirmLoading={setRoles.isPending}
        onCancel={() => setOpen(false)}
        okText={t('common:save')}
        onOk={() =>
          setRoles.mutate(selected, {
            onSuccess: () => {
              message.success(t('adminUsers:rolesUpdated'));
              setOpen(false);
            },
            onError: (e: unknown) =>
              message.error(e instanceof Error ? e.message : t('adminUsers:actionFailed')),
          })
        }
      >
        <Select
          mode="multiple"
          style={{ width: '100%' }}
          data-testid="role-multiselect"
          value={selected}
          onChange={setSelected}
          options={roleOptions}
        />
      </Modal>
    </>
  );
}

function StatusToggle({ user }: { user: AdminUser }) {
  const { t } = useTranslation(['adminUsers', 'common']);
  const update = useUpdateAdminUser(user.id);
  const next = user.status === 'active' ? 'disabled' : 'active';
  return (
    <Popconfirm
      title={t('adminUsers:confirmStatus', {
        status: t(`adminUsers:status_${next}`),
      })}
      onConfirm={() =>
        update.mutate(
          { status: next },
          {
            onSuccess: () => message.success(t('adminUsers:statusUpdated')),
            onError: (e: unknown) =>
              message.error(e instanceof Error ? e.message : t('adminUsers:actionFailed')),
          },
        )
      }
    >
      <Button size="small" data-testid="toggle-status-btn">
        {user.status === 'active'
          ? t('adminUsers:disable')
          : t('adminUsers:enable')}
      </Button>
    </Popconfirm>
  );
}

export function AdminUserListPage() {
  const { t } = useTranslation(['adminUsers', 'common']);
  const { data: users, isLoading } = useAdminUsers();
  const { data: roles } = useRoles();
  const create = useCreateAdminUser();
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();

  const roleOptions = (roles ?? []).map((r) => ({ value: r.id, label: r.name }));

  async function onCreate() {
    const values = await form.validateFields();
    create.mutate(
      {
        email: values.email,
        password: values.password,
        displayName: values.displayName,
        roleIds: values.roleIds ?? [],
      },
      {
        onSuccess: () => {
          message.success(t('adminUsers:created'));
          setOpen(false);
          form.resetFields();
        },
        onError: (e: unknown) =>
          message.error(e instanceof Error ? e.message : t('adminUsers:createFailed')),
      },
    );
  }

  const columns = [
    { title: t('adminUsers:email'), dataIndex: 'email', key: 'email' },
    {
      title: t('common:name'),
      dataIndex: 'displayName',
      key: 'displayName',
      render: (v: string | null) => v || '—',
    },
    {
      title: t('adminUsers:roles'),
      key: 'roles',
      render: (_: unknown, u: AdminUser) =>
        u.roles.length === 0
          ? '—'
          : u.roles.map((r) => <Tag key={r.id}>{r.name}</Tag>),
    },
    {
      title: t('common:status'),
      dataIndex: 'status',
      key: 'status',
      render: (s: string) => (
        <Tag color={s === 'active' ? 'green' : 'default'}>
          {t(`adminUsers:status_${s}`, s)}
        </Tag>
      ),
    },
    {
      title: t('common:actions'),
      key: 'actions',
      render: (_: unknown, u: AdminUser) => (
        <Space>
          <RoleEditor user={u} roleOptions={roleOptions} />
          <StatusToggle user={u} />
        </Space>
      ),
    },
  ];

  return (
    <Card
      title={t('adminUsers:title')}
      extra={
        <Button
          type="primary"
          data-testid="new-admin-user-btn"
          onClick={() => setOpen(true)}
        >
          {t('adminUsers:newUser')}
        </Button>
      }
    >
      <Table<AdminUser>
        rowKey="id"
        loading={isLoading}
        dataSource={users ?? []}
        columns={columns}
        pagination={false}
      />

      <Modal
        title={t('adminUsers:newUser')}
        open={open}
        confirmLoading={create.isPending}
        onCancel={() => setOpen(false)}
        onOk={onCreate}
        okText={t('common:save')}
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="email"
            label={t('adminUsers:email')}
            rules={[
              { required: true, type: 'email', message: t('adminUsers:emailInvalid') },
            ]}
          >
            <Input data-testid="admin-email-input" />
          </Form.Item>
          <Form.Item
            name="password"
            label={t('adminUsers:password')}
            rules={[{ required: true, min: 8, message: t('adminUsers:passwordRule') }]}
          >
            <Input.Password data-testid="admin-password-input" />
          </Form.Item>
          <Form.Item name="displayName" label={t('common:name')}>
            <Input data-testid="admin-name-input" />
          </Form.Item>
          <Form.Item name="roleIds" label={t('adminUsers:roles')}>
            <Select
              mode="multiple"
              data-testid="admin-roles-select"
              options={roleOptions}
            />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
