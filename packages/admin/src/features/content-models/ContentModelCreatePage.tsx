/**
 * Content model create form.
 *
 * Phase-1 form: name, slug, and a structured list of field definitions
 * (key/label/type, plus options for select and target for relation). Field
 * definitions are validated with the shared `validateFieldDefinitions` before
 * submit so the form rejects exactly what the backend would (e.g. duplicate
 * field keys), surfacing the errors inline instead of round-tripping.
 */

import { useState } from 'react';
import {
  Card,
  Form,
  Input,
  Button,
  Space,
  Switch,
  Alert,
  Typography,
  message,
} from 'antd';
import { MinusCircleOutlined, PlusOutlined } from '@ant-design/icons';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  validateFieldDefinitions,
  ContentFieldType,
  type ContentFieldDefinition,
} from '@agentcms/shared';
import {
  createContentModelRequest,
  updateContentModelRequest,
} from './api.js';
import { useContentModels } from './useContentModels.js';
import { useSessionStore } from '../../store/session.js';
import { slugify } from '../../lib/slugify.js';

const FIELD_TYPE_LABELS: Record<string, string> = {
  text: '单行文本',
  richText: '长文本 / 富文本',
  number: '数字',
  boolean: '开关（是/否）',
  date: '日期',
  media: '图片 / 媒体',
  select: '下拉选择',
  relation: '关联其他内容',
  json: 'JSON 数据',
};

const FIELD_TYPE_OPTIONS = Object.values(ContentFieldType).map((ty) => ({
  label: FIELD_TYPE_LABELS[ty] ?? ty,
  value: ty,
}));

/** Starter templates so non-devs skip hand-building a schema. */
interface Template {
  key: string;
  name: string;
  slug: string;
  fields: Array<{ key: string; label: string; type: string }>;
}

export const TEMPLATES: Template[] = [
  {
    key: 'article',
    name: '文章',
    slug: 'article',
    fields: [
      { key: 'body', label: '正文', type: ContentFieldType.RichText },
      { key: 'summary', label: '摘要', type: ContentFieldType.Text },
      { key: 'cover_image', label: '封面图', type: ContentFieldType.Media },
    ],
  },
  {
    key: 'product',
    name: '产品',
    slug: 'product',
    fields: [
      { key: 'description', label: '产品描述', type: ContentFieldType.RichText },
      { key: 'price', label: '价格', type: ContentFieldType.Number },
      { key: 'image', label: '产品图', type: ContentFieldType.Media },
    ],
  },
  {
    key: 'page',
    name: '页面',
    slug: 'page',
    fields: [{ key: 'body', label: '正文', type: ContentFieldType.RichText }],
  },
  {
    key: 'faq',
    name: '常见问题',
    slug: 'faq',
    fields: [
      { key: 'question', label: '问题', type: ContentFieldType.Text },
      { key: 'answer', label: '答案', type: ContentFieldType.RichText },
    ],
  },
];

interface FormValues {
  name: string;
  slug: string;
  enabled: boolean;
  fields: Array<{
    key?: string;
    label?: string;
    type?: string;
    options?: string;
    targetModelId?: string;
  }>;
}

/** Maps the form's raw field rows to ContentFieldDefinition shape. */
function toFieldDefinitions(
  rows: FormValues['fields'],
): ContentFieldDefinition[] {
  return (rows ?? []).map((row) => {
    const def: ContentFieldDefinition = {
      key: (row.key ?? '').trim(),
      label: (row.label ?? '').trim(),
      type: row.type ?? '',
    };
    if (row.type === ContentFieldType.Select && row.options) {
      def.options = row.options
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);
    }
    if (row.type === ContentFieldType.Relation && row.targetModelId) {
      def.targetModelId = row.targetModelId.trim();
    }
    return def;
  });
}

/** Maps stored field definitions back to editable form rows. */
function toFieldRows(
  defs: ContentFieldDefinition[],
): FormValues['fields'] {
  return (defs ?? []).map((d) => ({
    key: d.key,
    label: d.label,
    type: d.type,
    options: Array.isArray(d.options) ? d.options.join(', ') : undefined,
    targetModelId: d.targetModelId,
  }));
}

export function ContentModelCreatePage() {
  const { t } = useTranslation(['modelForm', 'common']);
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const [form] = Form.useForm<FormValues>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const { data: models } = useContentModels();
  const [fieldErrors, setFieldErrors] = useState<string[]>([]);
  // In edit mode the slug already exists, so treat it as user-set (no auto-derive).
  const [slugEdited, setSlugEdited] = useState(isEdit);
  const [loaded, setLoaded] = useState(false);

  // Prefill once when editing and the target model arrives from the cache/query.
  const editModel = isEdit ? models?.find((m) => m.id === id) : undefined;
  if (isEdit && editModel && !loaded) {
    form.setFieldsValue({
      name: editModel.name,
      slug: editModel.slug,
      enabled: editModel.enabled,
      fields: toFieldRows(editModel.fields),
    });
    setLoaded(true);
  }

  // Auto-derive the slug from the name until the user edits the slug by hand.
  function onValuesChange(changed: Partial<FormValues>) {
    if ('slug' in changed) setSlugEdited(true);
    if ('name' in changed && !slugEdited) {
      form.setFieldValue('slug', slugify(String(changed.name ?? '')));
    }
  }

  function applyTemplate(tpl: Template) {
    form.setFieldsValue({
      name: tpl.name,
      slug: tpl.slug,
      enabled: true,
      fields: tpl.fields.map((f) => ({ ...f })),
    });
    setSlugEdited(true);
  }

  const mutation = useMutation({
    mutationFn: (values: FormValues) => {
      const payload = {
        name: values.name,
        slug: values.slug,
        enabled: values.enabled,
        fields: toFieldDefinitions(values.fields),
      };
      return isEdit
        ? updateContentModelRequest(
            token as string,
            siteId as string,
            id as string,
            payload,
          )
        : createContentModelRequest(token as string, siteId as string, payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['content-models', siteId] });
      navigate('/content-models');
    },
    onError: (err: unknown) => {
      // Surface server failures (most commonly a duplicate-slug 409) instead of
      // silently stopping the spinner with no feedback. ApiClientError messages
      // are already translated by the client; the conflict code gets a clear
      // Chinese hint pointing at the slug.
      const e = err as { code?: string; message?: string };
      if (e?.code === 'conflict') {
        message.error('该 Slug（网址别名）已被占用，请换一个');
      } else {
        message.error(e?.message || '保存失败，请稍后再试');
      }
    },
  });

  const onFinish = (values: FormValues) => {
    const fields = toFieldDefinitions(values.fields);
    const result = validateFieldDefinitions(fields);
    if (!result.ok) {
      setFieldErrors(result.errors.map((e) => e.message));
      return;
    }
    setFieldErrors([]);
    mutation.mutate(values);
  };

  return (
    <Card title={isEdit ? t('modelForm:editTitle') : t('modelForm:newTitle')}>
      {!isEdit && (
        <Alert
          type="info"
          showIcon
          closable
          style={{ marginBottom: 16 }}
          message={t('modelForm:introTitle')}
          description={t('modelForm:introBody')}
        />
      )}
      {!isEdit && (
        <div style={{ marginBottom: 16 }}>
          <span style={{ marginRight: 8 }}>{t('modelForm:templateHint')}</span>
          <Space wrap>
            {TEMPLATES.map((tpl) => (
              <Button
                key={tpl.key}
                size="small"
                data-testid={`template-${tpl.key}`}
                onClick={() => applyTemplate(tpl)}
              >
                {tpl.name}
              </Button>
            ))}
          </Space>
        </div>
      )}
      <Form<FormValues>
        form={form}
        layout="vertical"
        initialValues={{ enabled: true, fields: [] }}
        onFinish={onFinish}
        onValuesChange={onValuesChange}
      >
        <Form.Item
          label={t('modelForm:nameLabel')}
          name="name"
          rules={[{ required: true, message: t('modelForm:nameRequired') }]}
        >
          <Input data-testid="model-name-input" />
        </Form.Item>
        <Form.Item
          label={t('modelForm:slugLabel')}
          name="slug"
          tooltip={t('modelForm:slugTooltip')}
          extra={t('modelForm:slugExtra')}
          rules={[
            { required: true, message: t('modelForm:slugRequired') },
            {
              pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
              message: t('modelForm:slugPattern'),
            },
          ]}
        >
          <Input data-testid="model-slug-input" />
        </Form.Item>
        <Form.Item
          label={t('modelForm:enabledLabel')}
          name="enabled"
          valuePropName="checked"
        >
          <Switch />
        </Form.Item>

        <Typography.Title level={5}>{t('modelForm:fields')}</Typography.Title>
        <Typography.Paragraph type="secondary">
          {t('modelForm:fieldsHint')}
        </Typography.Paragraph>
        <Form.List name="fields">
          {(items, { add, remove }) => (
            <Space direction="vertical" style={{ width: '100%' }}>
              {items.map((item) => (
                <Space key={item.key} align="baseline" wrap>
                  <Form.Item name={[item.name, 'key']}>
                    <Input
                      placeholder={t('modelForm:fieldKeyPlaceholder')}
                      aria-label={t('modelForm:fieldKey')}
                    />
                  </Form.Item>
                  <Form.Item name={[item.name, 'label']}>
                    <Input
                      placeholder={t('modelForm:fieldLabelPlaceholder')}
                      aria-label={t('modelForm:fieldLabel')}
                    />
                  </Form.Item>
                  <Form.Item name={[item.name, 'type']}>
                    {/*
                     * Native select: antd's Select renders a portal dropdown
                     * whose internal `:where()` CSS selectors crash jsdom's
                     * nwsapi during tests. A native control is fully testable
                     * and sufficient for a type picker.
                     */}
                    <select
                      aria-label={t('modelForm:fieldType')}
                      style={{ minWidth: 120 }}
                    >
                      <option value="">{t('modelForm:typePlaceholder')}</option>
                      {FIELD_TYPE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </Form.Item>
                  <Form.Item name={[item.name, 'options']}>
                    <Input placeholder={t('modelForm:optionsPlaceholder')} />
                  </Form.Item>
                  <Form.Item name={[item.name, 'targetModelId']}>
                    <Input
                      placeholder={t('modelForm:relationTargetPlaceholder')}
                    />
                  </Form.Item>
                  <MinusCircleOutlined
                    aria-label={t('modelForm:removeField')}
                    onClick={() => remove(item.name)}
                  />
                </Space>
              ))}
              <Button
                type="dashed"
                onClick={() => add()}
                icon={<PlusOutlined />}
                data-testid="add-field"
              >
                {t('modelForm:addField')}
              </Button>
            </Space>
          )}
        </Form.List>

        {fieldErrors.length > 0 && (
          <Alert
            type="error"
            style={{ marginTop: 16 }}
            data-testid="field-errors"
            message={t('modelForm:validationFailed')}
            description={
              <ul>
                {fieldErrors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            }
          />
        )}

        <Form.Item style={{ marginTop: 16 }}>
          <Button
            type="primary"
            htmlType="submit"
            loading={mutation.isPending}
            data-testid="submit-model"
          >
            {isEdit ? t('common:save') : t('modelForm:create')}
          </Button>
        </Form.Item>
      </Form>
    </Card>
  );
}
