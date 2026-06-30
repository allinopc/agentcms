/**
 * Site settings page.
 *
 * Edits a single site's general configuration (name, custom domain, default
 * locale, timezone) and its per-site SMTP (email) settings with a test-send
 * action. Reached from the site list's "设置" row action and mounted at
 * /sites/:id/settings.
 */

import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Card,
  Form,
  Input,
  InputNumber,
  Select,
  Button,
  Space,
  Switch,
  Skeleton,
  message,
} from 'antd';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useSessionStore } from '../../store/session.js';
import {
  fetchSite,
  updateSiteRequest,
  fetchSmtpConfig,
  saveSmtpConfig,
  sendSmtpTest,
  type UpdateSitePayload,
  type SmtpConfigPayload,
} from '../../api/sites.js';

// A short, practical locale + timezone list. ponytail: hardcoded common values;
// swap for a full IANA list only if sites span more regions.
const LOCALES = ['zh-CN', 'en', 'zh-TW', 'ja', 'ko'];
const TIMEZONES = [
  'UTC',
  'Asia/Shanghai',
  'Asia/Tokyo',
  'Asia/Singapore',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
];

export function SiteSettingsPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation(['sites', 'common']);
  const token = useSessionStore((s) => s.token) as string;
  const queryClient = useQueryClient();
  const [form] = Form.useForm();
  const [smtpForm] = Form.useForm();
  const [testEmail, setTestEmail] = useState('');

  const { data: site, isLoading } = useQuery({
    queryKey: ['site', id],
    queryFn: () => fetchSite(token, id),
    enabled: Boolean(token && id),
  });

  const { data: smtp } = useQuery({
    queryKey: ['smtp-config', id],
    queryFn: () => fetchSmtpConfig(token, id),
    enabled: Boolean(token && id),
  });

  useEffect(() => {
    if (site) {
      form.setFieldsValue({
        name: site.name,
        domain: site.domain ?? '',
        defaultLocale: site.defaultLocale,
        timezone: site.timezone,
      });
    }
  }, [site, form]);

  useEffect(() => {
    if (smtp) {
      smtpForm.setFieldsValue({
        host: smtp.host,
        port: smtp.port || 587,
        username: smtp.username,
        fromAddress: smtp.fromAddress,
        enabled: smtp.enabled,
        password: '',
      });
    }
  }, [smtp, smtpForm]);

  const save = useMutation({
    mutationFn: (values: UpdateSitePayload) =>
      updateSiteRequest(token, id, values),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['site', id] });
      void queryClient.invalidateQueries({ queryKey: ['accessible-sites'] });
      message.success(t('sites:settings.saved'));
    },
    onError: (err: unknown) =>
      message.error(
        err instanceof Error ? err.message : t('sites:settings.saveFailed'),
      ),
  });

  const saveSmtp = useMutation({
    mutationFn: (payload: SmtpConfigPayload) =>
      saveSmtpConfig(token, id, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['smtp-config', id] });
      message.success(t('sites:settings.smtpSaved'));
      smtpForm.setFieldsValue({ password: '' });
    },
    onError: (err: unknown) =>
      message.error(
        err instanceof Error ? err.message : t('sites:settings.saveFailed'),
      ),
  });

  const testSend = useMutation({
    mutationFn: (to: string) => sendSmtpTest(token, id, to),
    onSuccess: (r) =>
      message.success(t('sites:settings.testSent', { to: r.to })),
    onError: (err: unknown) =>
      message.error(
        err instanceof Error ? err.message : t('sites:settings.testFailed'),
      ),
  });

  async function onSaveSmtp() {
    const v = await smtpForm.validateFields();
    saveSmtp.mutate({
      host: v.host,
      port: v.port,
      username: v.username || '',
      fromAddress: v.fromAddress,
      ...(v.password ? { password: v.password } : {}),
      enabled: v.enabled,
    });
  }

  async function onSave() {
    const values = await form.validateFields();
    save.mutate({
      name: values.name,
      // Empty string clears the domain server-side.
      domain: values.domain ?? '',
      defaultLocale: values.defaultLocale,
      timezone: values.timezone,
    });
  }

  if (isLoading) {
    return (
      <Card title={t('sites:settings.title')}>
        <Skeleton active />
      </Card>
    );
  }

  return (
    <Space direction="vertical" size="large" style={{ display: 'flex' }}>
      <Card
        title={t('sites:settings.title')}
        extra={<Button onClick={() => navigate('/sites')}>{t('sites:settings.back')}</Button>}
      >
        <Form form={form} layout="vertical" style={{ maxWidth: 520 }}>
          <Form.Item
            name="name"
            label={t('common:name')}
            rules={[{ required: true, message: t('sites:nameRequired') }]}
          >
            <Input data-testid="site-name-input" />
          </Form.Item>
          <Form.Item
            name="domain"
            label={t('sites:domain')}
            tooltip={t('sites:settings.domainTooltip')}
          >
            <Input placeholder="example.com" data-testid="site-domain-input" />
          </Form.Item>
          <Form.Item
            name="defaultLocale"
            label={t('sites:settings.defaultLocale')}
          >
            <Select
              data-testid="site-locale-select"
              options={LOCALES.map((l) => ({ value: l, label: l }))}
            />
          </Form.Item>
          <Form.Item name="timezone" label={t('sites:settings.timezone')}>
            <Select
              showSearch
              data-testid="site-timezone-select"
              options={TIMEZONES.map((tz) => ({ value: tz, label: tz }))}
            />
          </Form.Item>
          <Form.Item>
            <Button
              type="primary"
              onClick={onSave}
              loading={save.isPending}
              data-testid="site-save-button"
            >
              {t('common:save')}
            </Button>
          </Form.Item>
        </Form>
      </Card>

      <Card title={t('sites:settings.emailTitle')}>
        <Form
          form={smtpForm}
          layout="vertical"
          style={{ maxWidth: 520 }}
          initialValues={{ port: 587, enabled: false }}
        >
          <Form.Item
            name="enabled"
            label={t('sites:settings.smtpEnabled')}
            valuePropName="checked"
            tooltip={t('sites:settings.smtpEnabledTip')}
          >
            <Switch data-testid="smtp-enabled-switch" />
          </Form.Item>
          <Form.Item
            name="host"
            label={t('sites:settings.smtpHost')}
            rules={[{ required: true }]}
          >
            <Input data-testid="smtp-host-input" placeholder="smtp.example.com" />
          </Form.Item>
          <Form.Item name="port" label={t('sites:settings.smtpPort')}>
            <InputNumber
              min={1}
              max={65535}
              style={{ width: '100%' }}
              data-testid="smtp-port-input"
            />
          </Form.Item>
          <Form.Item name="username" label={t('sites:settings.smtpUser')}>
            <Input data-testid="smtp-user-input" autoComplete="off" />
          </Form.Item>
          <Form.Item
            name="password"
            label={t('sites:settings.smtpPassword')}
            tooltip={t('sites:settings.allinpaySecretTip')}
          >
            <Input.Password
              data-testid="smtp-password-input"
              autoComplete="new-password"
              placeholder={
                smtp?.hasPassword
                  ? t('sites:settings.allinpayKeyStored')
                  : t('sites:settings.allinpayKeyEmpty')
              }
            />
          </Form.Item>
          <Form.Item
            name="fromAddress"
            label={t('sites:settings.smtpFrom')}
            rules={[{ required: true }]}
          >
            <Input
              data-testid="smtp-from-input"
              placeholder="AgentCMS <no-reply@example.com>"
            />
          </Form.Item>
          <Form.Item>
            <Button
              type="primary"
              onClick={onSaveSmtp}
              loading={saveSmtp.isPending}
              data-testid="smtp-save-button"
            >
              {t('common:save')}
            </Button>
          </Form.Item>
        </Form>
        <Space.Compact style={{ width: '100%', maxWidth: 520 }}>
          <Input
            placeholder={t('sites:settings.testEmailPlaceholder')}
            value={testEmail}
            onChange={(e) => setTestEmail(e.target.value)}
            data-testid="smtp-test-input"
          />
          <Button
            onClick={() => testSend.mutate(testEmail)}
            loading={testSend.isPending}
            disabled={!testEmail}
            data-testid="smtp-test-button"
          >
            {t('sites:settings.sendTest')}
          </Button>
        </Space.Compact>
      </Card>
    </Space>
  );
}
