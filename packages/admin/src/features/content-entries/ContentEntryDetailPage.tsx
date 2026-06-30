/**
 * Content entry detail page.
 *
 * Shows an entry's status/review status, its field values + taxonomy, the
 * lifecycle actions, and its version history. Drafts can be edited inline
 * (title/slug/fields) via PATCH; non-drafts are read-only.
 *
 *  - "Submit for review" — available while the entry is a draft.
 *  - "Publish" — shown ONLY when the current admin holds the publish_content
 *    permission (authors and the Agent role never see it). Disabled once the
 *    entry is already published. The server enforces the same gates; this is a
 *    UX affordance, not the security boundary.
 */

import { useEffect, useRef, useState } from 'react';
import {
  Card,
  Descriptions,
  Tag,
  Button,
  Space,
  Alert,
  Spin,
  Table,
  Form,
  Input,
  Switch,
  Steps,
  Modal,
  DatePicker,
  message,
  Typography,
} from 'antd';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AdminPermission,
  ContentFieldType,
  type ContentFieldDefinition,
} from '@agentcms/shared';
import {
  useContentEntry,
  useContentVersions,
  useSubmitForReview,
  useUpdateDraft,
  useSetEntryTaxonomy,
  usePublish,
  useSchedulePublish,
  useCancelSchedule,
} from './useContentEntries.js';
import { useContentModels } from '../content-models/useContentModels.js';
import { MediaField } from './MediaField.js';
import { RichTextField, RichTextView } from './RichTextField.js';
import { useCategories, useTags } from '../taxonomy/useTaxonomy.js';
import { useSessionStore } from '../../store/session.js';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard.js';
import {
  CONTENT_STATUS,
  REVIEW_STATUS,
  ACCESS_LEVEL,
  statusMeta,
} from '../../lib/statusLabels.js';

/** Minimal shape of the dayjs object antd's DatePicker hands back — enough to
 * read it without taking a direct dayjs dependency (antd bundles it). */
interface DateValue {
  toISOString(): string;
  isBefore(date: unknown, unit?: string): boolean;
}

/** Coerces a raw form value into the typed value the field expects. */
function coerceValue(field: ContentFieldDefinition, raw: unknown): unknown {
  if (raw === undefined || raw === '') return undefined;
  if (field.type === ContentFieldType.Number) {
    const n = Number(raw);
    return Number.isNaN(n) ? raw : n;
  }
  if (field.type === ContentFieldType.Boolean) return Boolean(raw);
  return raw;
}

/** Renders a stored field value as readable text. */
function displayValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'boolean') return value ? '✓' : '✗';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function ContentEntryDetailPage() {
  const { t } = useTranslation(['contentDetail', 'common']);
  const { id } = useParams<{ id: string }>();
  const { data: entry, isLoading, isError, refetch } = useContentEntry(id);
  const { data: models } = useContentModels();
  const { data: versions } = useContentVersions(id);
  const permissions = useSessionStore((s) => s.permissions);
  const submit = useSubmitForReview();
  const publish = usePublish();
  const update = useUpdateDraft(id ?? '');
  const schedule = useSchedulePublish();
  const cancelSchedule = useCancelSchedule();
  const setTaxonomy = useSetEntryTaxonomy(id ?? '');
  const { data: allCategories } = useCategories();
  const { data: allTags } = useTags();
  const [editing, setEditing] = useState(false);
  const [form] = Form.useForm();
  const [taxOpen, setTaxOpen] = useState(false);
  const [selCats, setSelCats] = useState<string[]>([]);
  const [selTags, setSelTags] = useState<string[]>([]);
  // Autosave bookkeeping. `dirty` drives both the saved/saving chip and the
  // unsaved-leave guard. A 2s debounce timer fires the silent PATCH.
  const [dirty, setDirty] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [autoSaveError, setAutoSaveError] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleAt, setScheduleAt] = useState<DateValue | null>(null);
  const autosaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const canPublish = permissions.includes(AdminPermission.PublishContent);

  // Block navigation while edits are unsaved (dirty or a save is mid-flight).
  const unsavedGuard = useUnsavedGuard(
    editing && (dirty || update.isPending),
    t('contentDetail:unsavedWarning'),
  );

  // Clear any pending autosave timer on unmount.
  useEffect(() => {
    return () => {
      if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    };
  }, []);

  // A settled-but-errored query (bad id, network) leaves data undefined; show a
  // recoverable error instead of an infinite spinner.
  if (isError) {
    return (
      <Card title={t('contentDetail:title')}>
        <Alert
          type="error"
          showIcon
          message={t('common:loadFailed')}
          action={
            <Button size="small" onClick={() => void refetch()}>
              {t('common:retry')}
            </Button>
          }
        />
      </Card>
    );
  }

  if (isLoading || !entry) {
    return (
      <Card title={t('contentDetail:title')}>
        <Spin data-testid="entry-loading" />
      </Card>
    );
  }

  const isDraft = entry.status === 'draft';
  const isPublished = entry.status === 'published';
  const model = (models ?? []).find((m) => m.id === entry.modelId);
  const fields = model?.fields ?? [];

  // Publish workflow: 草稿 → 待审核 → 已发布. Step derives from status/review.
  const workflowStep = isPublished
    ? 2
    : entry.reviewStatus === 'pending'
      ? 1
      : 0;
  const nextStepHint = isPublished
    ? t('contentDetail:hintPublished')
    : entry.reviewStatus === 'pending'
      ? t('contentDetail:hintPending')
      : entry.reviewStatus === 'rejected'
        ? t('contentDetail:hintRejected')
        : t('contentDetail:hintDraft');

  function startEdit() {
    const initial: Record<string, unknown> = {
      title: entry!.title,
      slug: entry!.slug,
      accessLevel: entry!.accessLevel,
    };
    for (const field of fields) {
      initial[`field_${field.key}`] = entry!.data[field.key];
    }
    form.setFieldsValue(initial);
    setDirty(false);
    setLastSavedAt(null);
    setAutoSaveError(false);
    setEditing(true);
  }

  /** Leaves edit mode, discarding the in-progress edit. Cancels any pending
   * debounced autosave so a stale save can't fire after cancel. */
  function cancelEdit() {
    if (autosaveTimer.current) {
      clearTimeout(autosaveTimer.current);
      autosaveTimer.current = null;
    }
    setDirty(false);
    setAutoSaveError(false);
    setEditing(false);
  }

  /** Builds the update payload from current form values. */
  function buildPayload(values: Record<string, unknown>) {
    const data: Record<string, unknown> = {};
    for (const field of fields) {
      const coerced = coerceValue(field, values[`field_${field.key}`]);
      if (coerced !== undefined) data[field.key] = coerced;
    }
    return {
      title: values.title as string,
      slug: values.slug as string,
      data,
      accessLevel: values.accessLevel as string,
    };
  }

  /** Silent autosave: validates, PATCHes, updates the saved indicator. Skips
   * when validation fails (so a half-typed slug doesn't spam errors). A failed
   * PATCH surfaces a notification and an error state — edits are never lost, so
   * the user can retry via the manual Save button. */
  function autosave() {
    form
      .validateFields()
      .then((values) => {
        update.mutate(buildPayload(values), {
          onSuccess: () => {
            setDirty(false);
            setAutoSaveError(false);
            setLastSavedAt(new Date());
          },
          onError: () => {
            // Keep the edits and the dirty flag; reflect the failure instead of
            // silently showing "saved".
            setAutoSaveError(true);
            message.error(t('contentDetail:autoSaveFailed'));
          },
        });
      })
      .catch(() => {
        /* invalid form — wait for the user to fix it */
      });
  }

  // Debounce field changes into an autosave 2s after the last keystroke.
  function onEditValuesChange() {
    setDirty(true);
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    autosaveTimer.current = setTimeout(autosave, 2000);
  }

  async function onSave() {
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current);
    update.mutate(buildPayload(values), {
      onSuccess: () => {
        message.success(t('contentDetail:saved'));
        setDirty(false);
        setAutoSaveError(false);
        setLastSavedAt(new Date());
        setEditing(false);
      },
      onError: (err: unknown) =>
        message.error(
          err instanceof Error ? err.message : t('contentDetail:actionFailed'),
        ),
    });
  }

  function openTaxonomy() {
    setSelCats(entry!.categories.map((c) => c.id));
    setSelTags(entry!.tags.map((tg) => tg.id));
    setTaxOpen(true);
  }

  function saveTaxonomy() {
    setTaxonomy.mutate(
      { categoryIds: selCats, tagIds: selTags },
      {
        onSuccess: () => {
          message.success(t('contentDetail:saved'));
          setTaxOpen(false);
        },
        onError: (err: unknown) =>
          message.error(
            err instanceof Error ? err.message : t('contentDetail:actionFailed'),
          ),
      },
    );
  }

  function confirmSchedule() {
    if (!scheduleAt) return;
    schedule.mutate(
      { entryId: entry!.id, scheduledAt: scheduleAt.toISOString() },
      {
        onSuccess: () => {
          message.success(t('contentDetail:scheduleSet'));
          setScheduleOpen(false);
          setScheduleAt(null);
        },
        onError: (err: unknown) =>
          message.error(
            err instanceof Error ? err.message : t('contentDetail:actionFailed'),
          ),
      },
    );
  }

  const versionColumns = [
    { title: t('contentDetail:versionAction'), dataIndex: 'action', key: 'action' },
    { title: t('contentDetail:versionActor'), dataIndex: 'actorType', key: 'actorType' },
    {
      title: t('contentDetail:versionTime'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (v: string) => new Date(v).toLocaleString(),
    },
  ];

  return (
    <Space direction="vertical" style={{ width: '100%' }} size="large">
      {unsavedGuard}
      <Card data-testid="workflow-stepper">
        <Steps
          size="small"
          current={workflowStep}
          status={entry.reviewStatus === 'rejected' ? 'error' : 'process'}
          items={[
            { title: t('contentDetail:stepDraft') },
            { title: t('contentDetail:stepReview') },
            { title: t('contentDetail:stepPublished') },
          ]}
        />
        <Alert
          type={isPublished ? 'success' : 'info'}
          showIcon
          style={{ marginTop: 16 }}
          message={nextStepHint}
        />
      </Card>
      <Card
        title={entry.title}
        extra={
          isDraft && !editing ? (
            <Button data-testid="edit-btn" onClick={startEdit}>
              {t('contentDetail:edit')}
            </Button>
          ) : null
        }
      >
        <Descriptions column={1} bordered size="small">
          <Descriptions.Item label={t('common:slug')}>
            <code>{entry.slug}</code>
          </Descriptions.Item>
          <Descriptions.Item label={t('contentDetail:status')}>
            <Tag color={statusMeta(CONTENT_STATUS, entry.status).color} data-testid="detail-status">
              {statusMeta(CONTENT_STATUS, entry.status).label}
            </Tag>
          </Descriptions.Item>
          <Descriptions.Item label={t('contentDetail:review')}>
            <Tag color={statusMeta(REVIEW_STATUS, entry.reviewStatus).color} data-testid="detail-review-status">
              {statusMeta(REVIEW_STATUS, entry.reviewStatus).label}
            </Tag>
          </Descriptions.Item>
          <Descriptions.Item label={t('contentDetail:accessLevel')}>
            <Tag
              color={statusMeta(ACCESS_LEVEL, entry.accessLevel).color}
              data-testid="detail-access-level"
            >
              {statusMeta(ACCESS_LEVEL, entry.accessLevel).label}
            </Tag>
          </Descriptions.Item>
          <Descriptions.Item label={t('contentDetail:categories')}>
            {entry.categories.length === 0
              ? t('contentDetail:noValue')
              : entry.categories.map((cat) => <Tag key={cat.id}>{cat.name}</Tag>)}
          </Descriptions.Item>
          <Descriptions.Item label={t('contentDetail:tags')}>
            {entry.tags.length === 0
              ? t('contentDetail:noValue')
              : entry.tags.map((tag) => <Tag key={tag.id}>{tag.name}</Tag>)}
          </Descriptions.Item>
        </Descriptions>

        {!editing && fields.length > 0 && (
          <>
            <Typography.Title level={5} style={{ marginTop: 16 }}>
              {t('contentDetail:fields')}
            </Typography.Title>
            <Descriptions column={1} bordered size="small">
              {fields.map((field) => (
                <Descriptions.Item
                  key={field.key}
                  label={field.label || field.key}
                >
                  <span data-testid={`field-value-${field.key}`}>
                    {field.type === ContentFieldType.RichText &&
                    typeof entry.data[field.key] === 'string' &&
                    entry.data[field.key] ? (
                      <RichTextView html={entry.data[field.key] as string} />
                    ) : field.type === ContentFieldType.Media &&
                      typeof entry.data[field.key] === 'string' &&
                      entry.data[field.key] ? (
                      <img
                        src={entry.data[field.key] as string}
                        alt={field.label || field.key}
                        style={{ maxHeight: 160, maxWidth: 240 }}
                      />
                    ) : (
                      displayValue(entry.data[field.key]) ||
                      t('contentDetail:noValue')
                    )}
                  </span>
                </Descriptions.Item>
              ))}
            </Descriptions>
          </>
        )}

        {editing && (
          <Form
            form={form}
            layout="vertical"
            style={{ marginTop: 16 }}
            onValuesChange={onEditValuesChange}
          >
            <div data-testid="autosave-status" style={{ marginBottom: 8 }}>
              {update.isPending ? (
                <Typography.Text type="secondary">
                  {t('contentDetail:saving')}
                </Typography.Text>
              ) : autoSaveError ? (
                <Typography.Text type="danger">
                  {t('contentDetail:autoSaveFailed')}
                </Typography.Text>
              ) : lastSavedAt ? (
                <Typography.Text type="success">
                  {t('contentDetail:autoSaved', {
                    time: lastSavedAt.toLocaleTimeString(),
                  })}
                </Typography.Text>
              ) : dirty ? (
                <Typography.Text type="warning">
                  {t('contentDetail:unsavedChanges')}
                </Typography.Text>
              ) : null}
            </div>
            <Form.Item
              label={t('common:name')}
              name="title"
              rules={[{ required: true }]}
            >
              <Input data-testid="edit-title-input" />
            </Form.Item>
            <Form.Item
              label={t('common:slug')}
              name="slug"
              rules={[
                { required: true },
                {
                  pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
                  message: t('common:slug'),
                },
              ]}
            >
              <Input data-testid="edit-slug-input" />
            </Form.Item>
            <Form.Item
              label={t('contentDetail:accessLevel')}
              name="accessLevel"
            >
              <select
                aria-label={t('contentDetail:accessLevel')}
                data-testid="edit-access-select"
                style={{ minWidth: 200 }}
              >
                {['public', 'login_required', 'member', 'paid'].map((v) => (
                  <option key={v} value={v}>
                    {statusMeta(ACCESS_LEVEL, v).label}
                  </option>
                ))}
              </select>
            </Form.Item>
            {fields.map((field) => (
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
                    data-testid={`edit-field-${field.key}`}
                  />
                )}
              </Form.Item>
            ))}
            <Space>
              <Button
                type="primary"
                data-testid="save-btn"
                loading={update.isPending}
                onClick={onSave}
              >
                {t('contentDetail:save')}
              </Button>
              <Button onClick={cancelEdit}>
                {t('common:cancel')}
              </Button>
            </Space>
          </Form>
        )}

        {!editing && (
          <Space style={{ marginTop: 16 }}>
            <Button
              data-testid="manage-taxonomy-btn"
              onClick={openTaxonomy}
            >
              {t('contentDetail:manageTaxonomy')}
            </Button>
            <Button
              data-testid="submit-review-btn"
              disabled={!isDraft || entry.reviewStatus === 'pending'}
              loading={submit.isPending}
              onClick={() => submit.mutate(entry.id)}
            >
              {t('contentDetail:submitForReview')}
            </Button>
            {canPublish && (
              <Button
                type="primary"
                data-testid="publish-btn"
                disabled={isPublished}
                loading={publish.isPending}
                onClick={() => publish.mutate(entry.id)}
              >
                {t('contentDetail:publish')}
              </Button>
            )}
            {canPublish && isDraft && (
              <Button
                data-testid="schedule-btn"
                onClick={() => setScheduleOpen(true)}
              >
                {t('contentDetail:schedulePublish')}
              </Button>
            )}
          </Space>
        )}

        {!editing && entry.scheduledAt && (
          <Alert
            type="info"
            showIcon
            style={{ marginTop: 16 }}
            data-testid="scheduled-alert"
            message={t('contentDetail:scheduledFor', {
              time: new Date(entry.scheduledAt).toLocaleString(),
            })}
            action={
              <Button
                size="small"
                data-testid="cancel-schedule-btn"
                loading={cancelSchedule.isPending}
                onClick={() => cancelSchedule.mutate(entry.id)}
              >
                {t('contentDetail:cancelSchedule')}
              </Button>
            }
          />
        )}

        {(submit.isError || publish.isError) && (
          <Alert
            type="error"
            style={{ marginTop: 16 }}
            message={
              ((submit.error ?? publish.error) as Error | undefined)?.message ??
              t('contentDetail:actionFailed')
            }
          />
        )}
      </Card>

      <Modal
        title={t('contentDetail:manageTaxonomy')}
        open={taxOpen}
        onOk={saveTaxonomy}
        confirmLoading={setTaxonomy.isPending}
        onCancel={() => setTaxOpen(false)}
        okText={t('contentDetail:save')}
      >
        <div style={{ marginBottom: 12 }}>
          <div style={{ marginBottom: 4 }}>{t('contentDetail:categories')}</div>
          <select
            multiple
            aria-label={t('contentDetail:categories')}
            data-testid="tax-categories"
            value={selCats}
            onChange={(e) =>
              setSelCats(Array.from(e.target.selectedOptions, (o) => o.value))
            }
            style={{ width: '100%', minHeight: 96 }}
          >
            {(allCategories ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <div style={{ marginBottom: 4 }}>{t('contentDetail:tags')}</div>
          <select
            multiple
            aria-label={t('contentDetail:tags')}
            data-testid="tax-tags"
            value={selTags}
            onChange={(e) =>
              setSelTags(Array.from(e.target.selectedOptions, (o) => o.value))
            }
            style={{ width: '100%', minHeight: 96 }}
          >
            {(allTags ?? []).map((tg) => (
              <option key={tg.id} value={tg.id}>
                {tg.name}
              </option>
            ))}
          </select>
        </div>
      </Modal>

      <Modal
        title={t('contentDetail:schedulePublish')}
        open={scheduleOpen}
        onOk={confirmSchedule}
        okButtonProps={{
          disabled: !scheduleAt,
          loading: schedule.isPending,
          'data-testid': 'schedule-confirm-btn',
        }}
        onCancel={() => setScheduleOpen(false)}
        okText={t('contentDetail:scheduleConfirm')}
        cancelText={t('common:cancel')}
      >
        <p>{t('contentDetail:scheduleHint')}</p>
        <DatePicker
          showTime
          style={{ width: '100%' }}
          data-testid="schedule-datepicker"
          value={scheduleAt as never}
          onChange={(d) => setScheduleAt(d as DateValue | null)}
          disabledDate={(d) => (d as DateValue).isBefore(Date.now(), 'day')}
        />
      </Modal>

      <Card title={t('contentDetail:versions')} data-testid="versions-card">
        <Table
          rowKey="id"
          size="small"
          dataSource={versions ?? []}
          columns={versionColumns}
          pagination={false}
          locale={{ emptyText: t('contentDetail:noVersions') }}
        />
      </Card>
    </Space>
  );
}
