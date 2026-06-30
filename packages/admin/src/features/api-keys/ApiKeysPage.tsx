/**
 * API key management page.
 *
 * Lists the active site's Agent API keys and creates new scoped keys. A created
 * key's plaintext is shown exactly once in a modal (never retrievable again).
 * Scope options come from the shared Agent allow-list (now including
 * publish/delete); only the user/commerce mutations (modify_*) remain
 * non-selectable, matching backend validation.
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
  Alert,
  Typography,
  Popconfirm,
  message,
} from 'antd';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { AGENT_ALLOWED_ACTIONS } from '@agentcms/shared';
import { useSessionStore } from '../../store/session.js';
import {
  useApiKeyList,
  useCreateApiKey,
  useDisableApiKey,
} from './useApiKeys.js';
import { scopeMeta, RECOMMENDED_SCOPE } from '../../lib/scopeMeta.js';
import type { ApiKeySummary } from './api.js';

function buildColumns(
  t: TFunction<['apiKeys', 'common']>,
  onDisable: (id: string) => void,
  disabling: boolean,
) {
  return [
    {
      title: t('common:name'),
      dataIndex: 'name',
      key: 'name',
      render: (name: string) => <span data-testid="key-name">{name}</span>,
    },
    {
      title: t('apiKeys:scope'),
      dataIndex: 'scope',
      key: 'scope',
      render: (scope: string[]) => (
        <Space wrap>
          {scope.map((s) => (
            <Tag key={s}>{scopeMeta(s).label}</Tag>
          ))}
        </Space>
      ),
    },
    {
      title: t('common:status'),
      dataIndex: 'enabled',
      key: 'enabled',
      render: (enabled: boolean) => (
        <Tag color={enabled ? 'green' : 'default'}>
          {enabled ? t('common:enabled') : t('common:disabled')}
        </Tag>
      ),
    },
    {
      title: t('common:actions'),
      key: 'actions',
      render: (_: unknown, record: ApiKeySummary) =>
        record.enabled ? (
          <Popconfirm
            title={t('apiKeys:disableConfirm')}
            onConfirm={() => onDisable(record.id)}
            okButtonProps={{ loading: disabling }}
          >
            <Button type="link" danger data-testid="disable-key">
              {t('common:disable')}
            </Button>
          </Popconfirm>
        ) : null,
    },
  ];
}

export function ApiKeysPage() {
  const { t } = useTranslation(['apiKeys', 'common']);
  const currentSiteId = useSessionStore((s) => s.currentSiteId);
  const { data, isLoading } = useApiKeyList();
  const createMutation = useCreateApiKey();
  const disableMutation = useDisableApiKey();
  const [form] = Form.useForm<{ name: string; scope: string[] }>();
  const [modalOpen, setModalOpen] = useState(false);
  const [createdKey, setCreatedKey] = useState<string | null>(null);

  if (!currentSiteId) {
    return (
      <Card title={t('apiKeys:title')}>
        <Alert type="info" message={t('apiKeys:selectSite')} />
      </Card>
    );
  }

  const scopeOptions = AGENT_ALLOWED_ACTIONS.map((a) => {
    const meta = scopeMeta(a);
    return {
      value: a,
      label: (
        <span>
          {meta.label}
          <Typography.Text type="secondary" style={{ marginLeft: 8 }}>
            {meta.desc}
          </Typography.Text>
        </span>
      ),
    };
  });

  function selectRecommended() {
    form.setFieldValue('scope', RECOMMENDED_SCOPE);
  }

  function selectAll() {
    form.setFieldValue('scope', [...AGENT_ALLOWED_ACTIONS]);
  }

  async function onCreate() {
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    createMutation.mutate(
      { name: values.name, scope: values.scope },
      {
        onSuccess: (result) => {
          setModalOpen(false);
          form.resetFields();
          setCreatedKey(result.key);
        },
        onError: (err) => {
          message.error(err.message);
        },
      },
    );
  }

  return (
    <Card
      title={t('apiKeys:title')}
      extra={
        <Button
          type="primary"
          onClick={() => setModalOpen(true)}
          data-testid="new-key"
        >
          {t('apiKeys:newKey')}
        </Button>
      }
    >
      <Table<ApiKeySummary>
        rowKey="id"
        loading={isLoading}
        dataSource={data?.items ?? []}
        columns={buildColumns(
          t,
          (id) => disableMutation.mutate(id),
          disableMutation.isPending,
        )}
        pagination={false}
      />

      <Modal
        title={t('apiKeys:newKey')}
        open={modalOpen}
        onOk={onCreate}
        onCancel={() => setModalOpen(false)}
        confirmLoading={createMutation.isPending}
        okText={t('apiKeys:create')}
        cancelText={t('common:cancel')}
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{ scope: RECOMMENDED_SCOPE }}
        >
          <Form.Item
            label={t('common:name')}
            name="name"
            rules={[{ required: true, message: t('apiKeys:nameRequired') }]}
          >
            <Input data-testid="key-name-input" />
          </Form.Item>
          <Form.Item
            label={t('apiKeys:scope')}
            name="scope"
            tooltip={t('apiKeys:scopeTooltip')}
            extra={
              <Space size="small" style={{ marginTop: 4 }}>
                <Button type="link" size="small" onClick={selectRecommended}>
                  {t('apiKeys:useRecommended')}
                </Button>
                <Button type="link" size="small" onClick={selectAll}>
                  {t('apiKeys:selectAll')}
                </Button>
              </Space>
            }
            rules={[{ required: true, message: t('apiKeys:scopeRequired') }]}
          >
            <Checkbox.Group
              options={scopeOptions}
              data-testid="key-scope"
              style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
            />
          </Form.Item>
          <Alert
            type="success"
            showIcon
            message={t('apiKeys:safetyNote')}
          />
        </Form>
      </Modal>

      <Modal
        title={t('apiKeys:createdTitle')}
        open={createdKey !== null}
        onCancel={() => setCreatedKey(null)}
        onOk={() => setCreatedKey(null)}
        okText={t('apiKeys:gotIt')}
        cancelButtonProps={{ style: { display: 'none' } }}
      >
        <Alert
          type="warning"
          showIcon
          message={t('apiKeys:createdWarning')}
          style={{ marginBottom: 12 }}
        />
        <Typography.Paragraph
          copyable={{ text: createdKey ?? '' }}
          code
          data-testid="created-key"
        >
          {createdKey}
        </Typography.Paragraph>
      </Modal>
    </Card>
  );
}
