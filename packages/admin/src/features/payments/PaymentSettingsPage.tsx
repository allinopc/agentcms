/**
 * Payment settings page.
 *
 * Per-site payment provider configuration, surfaced as a top-level nav item so
 * it isn't buried in site settings. Operates on the currently selected site
 * (header switcher → currentSiteId), mirroring how the content and order pages
 * scope to the active site.
 *
 * All three providers (Allinpay SYB, Stripe, Alipay) store credentials
 * per-tenant, encrypted at rest. Secrets are never returned by the API — each
 * form shows whether a secret is set and only sends a value when the admin
 * types a new one (omit-to-keep).
 */

import { useEffect } from 'react';
import {
  Card,
  Form,
  Input,
  Select,
  Button,
  Space,
  Switch,
  Alert,
  message,
} from 'antd';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useSessionStore } from '../../store/session.js';
import {
  fetchAllinpayConfig,
  saveAllinpayConfig,
  fetchStripeConfig,
  saveStripeConfig,
  fetchAlipayConfig,
  saveAlipayConfig,
  type AllinpayConfigPayload,
  type StripeConfigPayload,
  type AlipayConfigPayload,
} from '../../api/sites.js';

export function PaymentSettingsPage() {
  const { t } = useTranslation(['sites', 'common', 'nav']);
  const token = useSessionStore((s) => s.token) as string;
  const siteId = useSessionStore((s) => s.currentSiteId) ?? '';
  const queryClient = useQueryClient();

  const [allinpayForm] = Form.useForm();
  const [stripeForm] = Form.useForm();
  const [alipayForm] = Form.useForm();

  const { data: allinpay } = useQuery({
    queryKey: ['allinpay-config', siteId],
    queryFn: () => fetchAllinpayConfig(token, siteId),
    enabled: Boolean(token && siteId),
  });
  const { data: stripe } = useQuery({
    queryKey: ['stripe-config', siteId],
    queryFn: () => fetchStripeConfig(token, siteId),
    enabled: Boolean(token && siteId),
  });
  const { data: alipay } = useQuery({
    queryKey: ['alipay-config', siteId],
    queryFn: () => fetchAlipayConfig(token, siteId),
    enabled: Boolean(token && siteId),
  });

  useEffect(() => {
    if (allinpay) {
      allinpayForm.setFieldsValue({
        cusId: allinpay.cusId,
        appId: allinpay.appId,
        signType: allinpay.signType || 'RSA2',
        gatewayUrl: allinpay.gatewayUrl,
        enabled: allinpay.enabled,
        privateKey: '',
        publicKey: '',
      });
    }
  }, [allinpay, allinpayForm]);

  useEffect(() => {
    if (stripe) {
      stripeForm.setFieldsValue({
        enabled: stripe.enabled,
        secretKey: '',
        webhookSecret: '',
      });
    }
  }, [stripe, stripeForm]);

  useEffect(() => {
    if (alipay) {
      alipayForm.setFieldsValue({
        appId: alipay.appId,
        gatewayUrl: alipay.gatewayUrl,
        enabled: alipay.enabled,
        privateKey: '',
        publicKey: '',
      });
    }
  }, [alipay, alipayForm]);

  const onError = (err: unknown) =>
    message.error(
      err instanceof Error ? err.message : t('sites:settings.saveFailed'),
    );

  const saveAllinpay = useMutation({
    mutationFn: (payload: AllinpayConfigPayload) =>
      saveAllinpayConfig(token, siteId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['allinpay-config', siteId],
      });
      message.success(t('sites:settings.allinpaySaved'));
      allinpayForm.setFieldsValue({ privateKey: '', publicKey: '' });
    },
    onError,
  });

  const saveStripe = useMutation({
    mutationFn: (payload: StripeConfigPayload) =>
      saveStripeConfig(token, siteId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['stripe-config', siteId],
      });
      message.success(t('sites:settings.stripeSaved'));
      stripeForm.setFieldsValue({ secretKey: '', webhookSecret: '' });
    },
    onError,
  });

  const saveAlipay = useMutation({
    mutationFn: (payload: AlipayConfigPayload) =>
      saveAlipayConfig(token, siteId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['alipay-config', siteId],
      });
      message.success(t('sites:settings.alipaySaved'));
      alipayForm.setFieldsValue({ privateKey: '', publicKey: '' });
    },
    onError,
  });

  async function onSaveAllinpay() {
    const v = await allinpayForm.validateFields();
    saveAllinpay.mutate({
      cusId: v.cusId,
      appId: v.appId,
      signType: v.signType,
      gatewayUrl: v.gatewayUrl,
      ...(v.privateKey ? { privateKey: v.privateKey } : {}),
      ...(v.publicKey ? { publicKey: v.publicKey } : {}),
      enabled: v.enabled,
    });
  }

  async function onSaveStripe() {
    const v = await stripeForm.validateFields();
    saveStripe.mutate({
      ...(v.secretKey ? { secretKey: v.secretKey } : {}),
      ...(v.webhookSecret ? { webhookSecret: v.webhookSecret } : {}),
      enabled: v.enabled,
    });
  }

  async function onSaveAlipay() {
    const v = await alipayForm.validateFields();
    saveAlipay.mutate({
      appId: v.appId,
      gatewayUrl: v.gatewayUrl,
      ...(v.privateKey ? { privateKey: v.privateKey } : {}),
      ...(v.publicKey ? { publicKey: v.publicKey } : {}),
      enabled: v.enabled,
    });
  }

  const storedPlaceholder = (has: boolean | undefined) =>
    has
      ? t('sites:settings.allinpayKeyStored')
      : t('sites:settings.allinpayKeyEmpty');

  if (!siteId) {
    return (
      <Alert
        type="warning"
        showIcon
        message={t('common:noSiteSelected')}
        data-testid="payments-no-site"
      />
    );
  }

  return (
    <Space direction="vertical" size="large" style={{ display: 'flex' }}>
      <Card title={t('sites:settings.allinpayTitle')}>
        <Form
          form={allinpayForm}
          name="allinpay"
          layout="vertical"
          style={{ maxWidth: 520 }}
          initialValues={{ signType: 'RSA2', enabled: false }}
        >
          <Form.Item
            name="enabled"
            label={t('sites:settings.allinpayEnabled')}
            valuePropName="checked"
            tooltip={t('sites:settings.allinpayEnabledTip')}
          >
            <Switch data-testid="allinpay-enabled-switch" />
          </Form.Item>
          <Form.Item
            name="cusId"
            label={t('sites:settings.allinpayCusId')}
            rules={[{ required: true }]}
          >
            <Input data-testid="allinpay-cusid-input" placeholder="cusid" />
          </Form.Item>
          <Form.Item
            name="appId"
            label={t('sites:settings.allinpayAppId')}
            rules={[{ required: true }]}
          >
            <Input data-testid="allinpay-appid-input" placeholder="appid" />
          </Form.Item>
          <Form.Item name="signType" label={t('sites:settings.allinpaySignType')}>
            <Select
              data-testid="allinpay-signtype-select"
              options={[
                { value: 'RSA2', label: 'RSA2' },
                { value: 'RSA', label: 'RSA' },
              ]}
            />
          </Form.Item>
          <Form.Item
            name="gatewayUrl"
            label={t('sites:settings.allinpayGateway')}
            rules={[{ required: true }]}
          >
            <Input
              data-testid="allinpay-gateway-input"
              placeholder="https://syb.allinpay.com/apiweb/unitorder/pay"
            />
          </Form.Item>
          <Form.Item
            name="privateKey"
            label={t('sites:settings.allinpayPrivateKey')}
            tooltip={t('sites:settings.allinpaySecretTip')}
          >
            <Input.Password
              data-testid="allinpay-privatekey-input"
              autoComplete="new-password"
              placeholder={storedPlaceholder(allinpay?.hasPrivateKey)}
            />
          </Form.Item>
          <Form.Item
            name="publicKey"
            label={t('sites:settings.allinpayPublicKey')}
            tooltip={t('sites:settings.allinpaySecretTip')}
          >
            <Input.Password
              data-testid="allinpay-publickey-input"
              autoComplete="new-password"
              placeholder={storedPlaceholder(allinpay?.hasPublicKey)}
            />
          </Form.Item>
          <Form.Item>
            <Button
              type="primary"
              onClick={onSaveAllinpay}
              loading={saveAllinpay.isPending}
              data-testid="allinpay-save-button"
            >
              {t('common:save')}
            </Button>
          </Form.Item>
        </Form>
      </Card>

      <Card title={t('sites:settings.alipayTitle')}>
        <Form
          form={alipayForm}
          name="alipay"
          layout="vertical"
          style={{ maxWidth: 520 }}
          initialValues={{ enabled: false }}
        >
          <Form.Item
            name="enabled"
            label={t('sites:settings.alipayEnabled')}
            valuePropName="checked"
          >
            <Switch data-testid="alipay-enabled-switch" />
          </Form.Item>
          <Form.Item
            name="appId"
            label={t('sites:settings.alipayAppId')}
            rules={[{ required: true }]}
          >
            <Input data-testid="alipay-appid-input" placeholder="appid" />
          </Form.Item>
          <Form.Item
            name="gatewayUrl"
            label={t('sites:settings.alipayGateway')}
            rules={[{ required: true }]}
          >
            <Input
              data-testid="alipay-gateway-input"
              placeholder="https://openapi.alipay.com/gateway.do"
            />
          </Form.Item>
          <Form.Item
            name="privateKey"
            label={t('sites:settings.alipayPrivateKey')}
            tooltip={t('sites:settings.allinpaySecretTip')}
          >
            <Input.Password
              data-testid="alipay-privatekey-input"
              autoComplete="new-password"
              placeholder={storedPlaceholder(alipay?.hasPrivateKey)}
            />
          </Form.Item>
          <Form.Item
            name="publicKey"
            label={t('sites:settings.alipayPublicKey')}
            tooltip={t('sites:settings.allinpaySecretTip')}
          >
            <Input.Password
              data-testid="alipay-publickey-input"
              autoComplete="new-password"
              placeholder={storedPlaceholder(alipay?.hasPublicKey)}
            />
          </Form.Item>
          <Form.Item>
            <Button
              type="primary"
              onClick={onSaveAlipay}
              loading={saveAlipay.isPending}
              data-testid="alipay-save-button"
            >
              {t('common:save')}
            </Button>
          </Form.Item>
        </Form>
      </Card>

      <Card title={t('sites:settings.stripeTitle')}>
        <Form
          form={stripeForm}
          name="stripe"
          layout="vertical"
          style={{ maxWidth: 520 }}
          initialValues={{ enabled: false }}
        >
          <Form.Item
            name="enabled"
            label={t('sites:settings.stripeEnabled')}
            valuePropName="checked"
          >
            <Switch data-testid="stripe-enabled-switch" />
          </Form.Item>
          <Form.Item
            name="secretKey"
            label={t('sites:settings.stripeSecretKey')}
            tooltip={t('sites:settings.allinpaySecretTip')}
          >
            <Input.Password
              data-testid="stripe-secretkey-input"
              autoComplete="new-password"
              placeholder={storedPlaceholder(stripe?.hasSecretKey)}
            />
          </Form.Item>
          <Form.Item
            name="webhookSecret"
            label={t('sites:settings.stripeWebhookSecret')}
            tooltip={t('sites:settings.allinpaySecretTip')}
          >
            <Input.Password
              data-testid="stripe-webhooksecret-input"
              autoComplete="new-password"
              placeholder={storedPlaceholder(stripe?.hasWebhookSecret)}
            />
          </Form.Item>
          <Form.Item>
            <Button
              type="primary"
              onClick={onSaveStripe}
              loading={saveStripe.isPending}
              data-testid="stripe-save-button"
            >
              {t('common:save')}
            </Button>
          </Form.Item>
        </Form>
      </Card>
    </Space>
  );
}
