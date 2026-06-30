/**
 * Role management page (RBAC, P2.5).
 *
 * Lists roles with their granted permissions, lets a privileged admin create
 * custom roles, rename them, edit the permission set via a grouped checkbox
 * matrix, and delete unused custom roles. Preset roles are protected from
 * deletion server-side; their permissions remain editable.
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
  Checkbox,
  Space,
  Popconfirm,
  message,
} from 'antd';
import { useTranslation } from 'react-i18next';
import { ADMIN_PERMISSIONS } from '@agentcms/shared';
import {
  useRoles,
  useCreateRole,
  useSetRolePermissions,
  useDeleteRole,
} from './useAdminUsers.js';
import type { Role } from './api.js';

function PermissionEditor({ role }: { role: Role }) {
  const { t } = useTranslation(['adminUsers', 'common']);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const setPerms = useSetRolePermissions(role.id);

  function start() {
    setSelected(role.permissions);
    setOpen(true);
  }

  return (
    <>
      <Button size="small" data-testid="edit-perms-btn" onClick={start}>
        {t('adminUsers:editPermissions')}
      </Button>
      <Modal
        title={t('adminUsers:editPermissionsFor', { name: role.name })}
        open={open}
        width={520}
        confirmLoading={setPerms.isPending}
        onCancel={() => setOpen(false)}
        okText={t('common:save')}
        onOk={() =>
          setPerms.mutate(selected, {
            onSuccess: () => {
              message.success(t('adminUsers:permissionsUpdated'));
              setOpen(false);
            },
            onError: (e: unknown) =>
              message.error(e instanceof Error ? e.message : t('adminUsers:actionFailed')),
          })
        }
      >
        <Checkbox.Group
          style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
          value={selected}
          onChange={(v) => setSelected(v as string[])}
        >
          {ADMIN_PERMISSIONS.map((p) => (
            <Checkbox key={p} value={p} data-testid={`perm-${p}`}>
              {t(`permissions:${p}`, p)}
            </Checkbox>
          ))}
        </Checkbox.Group>
      </Modal>
    </>
  );
}

export function RoleListPage() {
  const { t } = useTranslation(['adminUsers', 'common']);
  const { data: roles, isLoading } = useRoles();
  const create = useCreateRole();
  const del = useDeleteRole();
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();

  async function onCreate() {
    const values = await form.validateFields();
    create.mutate(
      { key: values.key, name: values.name },
      {
        onSuccess: () => {
          message.success(t('adminUsers:roleCreated'));
          setOpen(false);
          form.resetFields();
        },
        onError: (e: unknown) =>
          message.error(e instanceof Error ? e.message : t('adminUsers:actionFailed')),
      },
    );
  }

  const columns = [
    {
      title: t('adminUsers:roleName'),
      dataIndex: 'name',
      key: 'name',
      render: (name: string, r: Role) => (
        <Space>
          {name}
          {r.isPreset && <Tag color="blue">{t('adminUsers:preset')}</Tag>}
        </Space>
      ),
    },
    {
      title: 'Key',
      dataIndex: 'key',
      key: 'key',
      render: (k: string) => <code>{k}</code>,
    },
    {
      title: t('adminUsers:permissionCount'),
      key: 'permCount',
      render: (_: unknown, r: Role) => r.permissions.length,
    },
    {
      title: t('common:actions'),
      key: 'actions',
      render: (_: unknown, r: Role) => (
        <Space>
          <PermissionEditor role={r} />
          {!r.isPreset && (
            <Popconfirm
              title={t('adminUsers:confirmDeleteRole')}
              onConfirm={() =>
                del.mutate(r.id, {
                  onSuccess: () => message.success(t('adminUsers:roleDeleted')),
                  onError: (e: unknown) =>
                    message.error(
                      e instanceof Error ? e.message : t('adminUsers:actionFailed'),
                    ),
                })
              }
            >
              <Button size="small" danger data-testid="delete-role-btn">
                {t('common:delete')}
              </Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  return (
    <Card
      title={t('adminUsers:rolesTitle')}
      extra={
        <Button
          type="primary"
          data-testid="new-role-btn"
          onClick={() => setOpen(true)}
        >
          {t('adminUsers:newRole')}
        </Button>
      }
    >
      <Table<Role>
        rowKey="id"
        loading={isLoading}
        dataSource={roles ?? []}
        columns={columns}
        pagination={false}
      />

      <Modal
        title={t('adminUsers:newRole')}
        open={open}
        confirmLoading={create.isPending}
        onCancel={() => setOpen(false)}
        onOk={onCreate}
        okText={t('common:save')}
      >
        <Form form={form} layout="vertical">
          <Form.Item
            name="key"
            label="Key"
            tooltip={t('adminUsers:roleKeyTooltip')}
            rules={[
              { required: true, message: t('adminUsers:roleKeyRequired') },
              {
                pattern: /^[a-z][a-z0-9_]*$/,
                message: t('adminUsers:roleKeyPattern'),
              },
            ]}
          >
            <Input data-testid="role-key-input" />
          </Form.Item>
          <Form.Item
            name="name"
            label={t('adminUsers:roleName')}
            rules={[{ required: true, message: t('adminUsers:roleNameRequired') }]}
          >
            <Input data-testid="role-name-input" />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
