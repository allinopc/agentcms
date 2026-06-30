/**
 * Create-draft page.
 *
 * The author picks a content model; the form then renders one input per field
 * defined on that model. Values are validated with the shared
 * `validateContentData` before submit (same rules the backend enforces), so
 * errors surface inline instead of round-tripping. On success a draft is
 * created and the user returns to the content list.
 *
 * Field type → input mapping is intentionally simple for phase 1: boolean uses
 * a Switch, number an input[type=number], everything else a text input. The
 * model type picker and the field controls use native elements to stay robust
 * under jsdom (antd Select renders a portal whose CSS crashes nwsapi in tests).
 */

import { useState, useEffect } from 'react';
import {
  Card,
  Form,
  Input,
  Button,
  Space,
  Alert,
  Typography,
  Switch,
} from 'antd';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  validateContentData,
  ContentFieldType,
  type ContentFieldDefinition,
} from '@agentcms/shared';
import { useContentModels } from '../content-models/useContentModels.js';
import { useCreateDraft } from './useContentEntries.js';
import { MediaField } from './MediaField.js';
import { RichTextField } from './RichTextField.js';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard.js';
import { slugify } from '../../lib/slugify.js';
import { ACCESS_LEVEL, statusMeta } from '../../lib/statusLabels.js';

// Beginner-facing subset of access levels (specific_plan/password are advanced).
const ACCESS_LEVEL_OPTIONS = [
  'public',
  'login_required',
  'member',
  'paid',
].map((v) => ({ value: v, label: statusMeta(ACCESS_LEVEL, v).label }));

/** Coerces a raw form value into the typed value the field expects. */
function coerceValue(field: ContentFieldDefinition, raw: unknown): unknown {
  if (raw === undefined || raw === '') return undefined;
  if (field.type === ContentFieldType.Number) {
    const n = Number(raw);
    return Number.isNaN(n) ? raw : n;
  }
  if (field.type === ContentFieldType.Boolean) {
    return Boolean(raw);
  }
  return raw;
}

/**
 * Renders a shared `validateContentData` error in Chinese using the field's
 * human label. The validator's `message` is English (it's shared with the API);
 * the UI is Chinese-only, so we rebuild the sentence from the stable `code` +
 * the model's field label, falling back to the raw message for unknown codes.
 */
function formatDataError(
  e: { key: string; code: string; message: string },
  fields: ContentFieldDefinition[],
): string {
  const label = fields.find((f) => f.key === e.key)?.label || e.key;
  switch (e.code) {
    case 'required':
      return `「${label}」不能为空`;
    case 'type_mismatch':
      return `「${label}」格式不正确`;
    case 'invalid_option':
      return `「${label}」的取值不在允许范围内`;
    case 'unknown_field':
      return `存在未知字段「${e.key}」`;
    default:
      return e.message;
  }
}

export function ContentDraftCreatePage() {
  const { t } = useTranslation(['draftForm', 'common']);
  const navigate = useNavigate();
  const { data: models } = useContentModels();
  const [modelId, setModelId] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [form] = Form.useForm();
  const [dataErrors, setDataErrors] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const mutation = useCreateDraft();

  // Warn before leaving with unsaved input (cleared once submit succeeds).
  const unsavedGuard = useUnsavedGuard(
    dirty && !mutation.isSuccess,
    t('draftForm:unsavedWarning'),
  );

  // Navigate away only AFTER the success has rendered, so the unsaved-guard
  // blocker already sees `!mutation.isSuccess === false` and won't fire a
  // spurious "unsaved changes" prompt. Doing this in the mutation onSuccess
  // callback instead races the navigate against React's re-render.
  useEffect(() => {
    if (mutation.isSuccess) navigate('/content');
  }, [mutation.isSuccess, navigate]);

  const selectedModel = (models ?? []).find((m) => m.id === modelId);

  // Auto-derive the slug from the title until the user edits the slug by hand.
  function onValuesChange(changed: Record<string, unknown>) {
    setDirty(true);
    if ('slug' in changed) setSlugEdited(true);
    if ('title' in changed && !slugEdited) {
      form.setFieldValue('slug', slugify(String(changed.title ?? '')));
    }
  }

  async function handleSubmit() {
    setDataErrors([]);
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    if (!selectedModel) {
      setDataErrors([t('draftForm:selectModelFirst')]);
      return;
    }

    const data: Record<string, unknown> = {};
    for (const field of selectedModel.fields) {
      const coerced = coerceValue(field, values[`field_${field.key}`]);
      if (coerced !== undefined) data[field.key] = coerced;
    }

    const result = validateContentData(selectedModel.fields, data);
    if (!result.ok) {
      setDataErrors(result.errors.map((e) => formatDataError(e, selectedModel.fields)));
      return;
    }

    mutation.mutate({
      modelId: selectedModel.id,
      title: values.title,
      slug: values.slug,
      data,
      accessLevel: values.accessLevel || undefined,
    });
  }

  return (
    <Card title={t('draftForm:newTitle')}>
      {unsavedGuard}
      <Form form={form} layout="vertical" onFinish={handleSubmit} onValuesChange={onValuesChange}>
        <Form.Item label={t('draftForm:contentModel')} required tooltip={t('draftForm:contentModelTooltip')}>
          <select
            aria-label={t('draftForm:contentModelAria')}
            data-testid="model-select"
            value={modelId}
            onChange={(e) => setModelId(e.target.value)}
            style={{ minWidth: 200 }}
          >
            <option value="">{t('draftForm:selectModel')}</option>
            {(models ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </Form.Item>

        <Form.Item
          label={t('draftForm:titleLabel')}
          name="title"
          rules={[{ required: true, message: t('draftForm:titleRequired') }]}
        >
          <Input data-testid="entry-title-input" />
        </Form.Item>
        <Form.Item
          label={t('draftForm:slugLabel')}
          name="slug"
          tooltip={t('draftForm:slugTooltip')}
          extra={t('draftForm:slugExtra')}
          rules={[
            { required: true, message: t('draftForm:slugRequired') },
            {
              pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
              message: t('draftForm:slugPattern'),
            },
          ]}
        >
          <Input data-testid="entry-slug-input" />
        </Form.Item>

        <Form.Item
          label={t('draftForm:accessLevel')}
          name="accessLevel"
          tooltip={t('draftForm:accessLevelTooltip')}
          initialValue="public"
        >
          <select
            aria-label={t('draftForm:accessLevel')}
            data-testid="entry-access-select"
            style={{ minWidth: 200 }}
          >
            {ACCESS_LEVEL_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Form.Item>

        {selectedModel && selectedModel.fields.length > 0 && (
          <>
            <Typography.Title level={5}>
              {t('draftForm:fields')}
            </Typography.Title>
            {selectedModel.fields.map((field) => (
              <Form.Item
                key={field.key}
                label={field.label || field.key}
                name={`field_${field.key}`}
                valuePropName={
                  field.type === ContentFieldType.Boolean ? 'checked' : 'value'
                }
              >
                {field.type === ContentFieldType.Boolean ? (
                  <Switch />
                ) : field.type === ContentFieldType.Media ? (
                  <MediaField ariaLabel={`field ${field.key}`} />
                ) : field.type === ContentFieldType.RichText ? (
                  <RichTextField ariaLabel={`field ${field.key}`} />
                ) : (
                  <Input
                    type={
                      field.type === ContentFieldType.Number ? 'number' : 'text'
                    }
                    aria-label={`field ${field.key}`}
                  />
                )}
              </Form.Item>
            ))}
          </>
        )}

        {dataErrors.length > 0 && (
          <Alert
            type="error"
            data-testid="data-errors"
            style={{ marginBottom: 16 }}
            message={t('draftForm:fixFollowing')}
            description={
              <ul style={{ margin: 0, paddingLeft: 20 }}>
                {dataErrors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            }
          />
        )}

        <Space>
          <Button
            type="primary"
            htmlType="submit"
            loading={mutation.isPending}
            data-testid="submit-draft"
          >
            {t('draftForm:createDraft')}
          </Button>
          <Button onClick={() => navigate('/content')}>
            {t('common:cancel')}
          </Button>
        </Space>

        {mutation.isError && (
          <Alert
            type="error"
            style={{ marginTop: 16 }}
            message={(mutation.error as Error).message}
          />
        )}
      </Form>
    </Card>
  );
}
