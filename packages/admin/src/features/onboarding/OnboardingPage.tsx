/**
 * Agent onboarding wizard (Phase 7 + P0.7).
 *
 * A 3-step guided flow for the flagship "connect my AI to my CMS" task,
 * rebuilt for non-technical / vibecoding users:
 *
 *   1. Pick capabilities in plain language (mapped to API-key scopes).
 *   2. Name + create the key inline — its plaintext is shown exactly once.
 *   3. Copy-paste a ready-made config for Claude Desktop (MCP), Cursor, or curl.
 *
 * The key plaintext lives only in component state for the session; on reload it
 * is gone (never retrievable), matching the security model. No new backend —
 * this composes the existing create-key endpoint + known MCP/Agent surfaces.
 */

import { useState } from 'react';
import {
  Card,
  Empty,
  Steps,
  Checkbox,
  Input,
  Button,
  Space,
  Alert,
  Typography,
  Segmented,
  message,
} from 'antd';
import { useTranslation } from 'react-i18next';
import { AGENT_ALLOWED_ACTIONS } from '@agentcms/shared';
import { useSessionStore } from '../../store/session.js';
import { useCreateApiKey } from '../api-keys/useApiKeys.js';
import { scopeMeta, RECOMMENDED_SCOPE } from '../../lib/scopeMeta.js';

type Target = 'claude' | 'cursor' | 'curl';

/** Builds the copy-paste config for a target client. */
function buildConfig(target: Target, origin: string, apiKey: string): string {
  const mcpUrl = `${origin}/api/mcp`;
  if (target === 'curl') {
    return [
      `# 读取内容（Agent API）`,
      `curl ${origin}/api/agent/content \\`,
      `  -H "x-api-key: ${apiKey}"`,
    ].join('\n');
  }
  // Claude Desktop and Cursor both use the MCP server config shape.
  return JSON.stringify(
    {
      mcpServers: {
        agentcms: {
          url: mcpUrl,
          headers: { 'x-api-key': apiKey },
        },
      },
    },
    null,
    2,
  );
}

export function OnboardingPage() {
  const { t } = useTranslation(['onboarding', 'common']);
  const currentSiteId = useSessionStore((s) => s.currentSiteId);
  const createKey = useCreateApiKey();

  const [step, setStep] = useState(0);
  const [scope, setScope] = useState<string[]>(RECOMMENDED_SCOPE);
  const [name, setName] = useState('');
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [target, setTarget] = useState<Target>('claude');

  if (!currentSiteId) {
    return (
      <Card title={t('onboarding:title')}>
        <Empty description={t('onboarding:selectSite')} />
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

  function onCreate() {
    createKey.mutate(
      { name: name.trim() || t('onboarding:defaultKeyName'), scope },
      {
        onSuccess: (result) => {
          setCreatedKey(result.key);
          setStep(2);
        },
        onError: (err) => message.error(err.message),
      },
    );
  }

  const origin = window.location.origin;
  const config = createdKey ? buildConfig(target, origin, createdKey) : '';

  async function copyConfig() {
    await navigator.clipboard.writeText(config);
    message.success(t('onboarding:configCopied'));
  }

  return (
    <Card title={t('onboarding:wizardTitle')}>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message={t('onboarding:introTitle')}
        description={t('onboarding:introBody')}
      />

      <Steps
        current={step}
        style={{ marginBottom: 24 }}
        items={[
          { title: t('onboarding:step1') },
          { title: t('onboarding:step2') },
          { title: t('onboarding:step3') },
        ]}
      />

      {step === 0 && (
        <Space direction="vertical" style={{ width: '100%' }} size="middle">
          <Typography.Text>{t('onboarding:step1Hint')}</Typography.Text>
          <Checkbox.Group
            options={scopeOptions}
            value={scope}
            onChange={(v) => setScope(v as string[])}
            data-testid="wizard-scope"
            style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
          />
          <Alert type="success" showIcon message={t('onboarding:safetyNote')} />
          <Button
            type="primary"
            disabled={scope.length === 0}
            onClick={() => setStep(1)}
            data-testid="wizard-next-1"
          >
            {t('common:next')}
          </Button>
        </Space>
      )}

      {step === 1 && (
        <Space direction="vertical" style={{ width: '100%' }} size="middle">
          <Typography.Text>{t('onboarding:step2Hint')}</Typography.Text>
          <Input
            placeholder={t('onboarding:keyNamePlaceholder')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            style={{ maxWidth: 320 }}
            data-testid="wizard-key-name"
          />
          <Space>
            <Button onClick={() => setStep(0)}>{t('common:back')}</Button>
            <Button
              type="primary"
              loading={createKey.isPending}
              onClick={onCreate}
              data-testid="wizard-create-key"
            >
              {t('onboarding:createKey')}
            </Button>
          </Space>
        </Space>
      )}

      {step === 2 && createdKey && (
        <Space direction="vertical" style={{ width: '100%' }} size="middle">
          <Alert
            type="warning"
            showIcon
            message={t('onboarding:keyOnceWarning')}
          />
          <Typography.Paragraph
            copyable={{ text: createdKey }}
            code
            data-testid="wizard-created-key"
          >
            {createdKey}
          </Typography.Paragraph>

          <Typography.Text strong>{t('onboarding:step3Hint')}</Typography.Text>
          <Segmented
            value={target}
            onChange={(v) => setTarget(v as Target)}
            options={[
              { label: 'Claude Desktop', value: 'claude' },
              { label: 'Cursor', value: 'cursor' },
              { label: 'curl', value: 'curl' },
            ]}
            data-testid="wizard-target"
          />
          <div style={{ position: 'relative' }}>
            <Button
              size="small"
              onClick={copyConfig}
              data-testid="wizard-copy-config"
              style={{ position: 'absolute', right: 8, top: 8, zIndex: 1 }}
            >
              {t('onboarding:copy')}
            </Button>
            <pre
              data-testid="wizard-config"
              style={{
                whiteSpace: 'pre-wrap',
                background: '#f6f6f6',
                padding: 16,
                borderRadius: 4,
                margin: 0,
              }}
            >
              {config}
            </pre>
          </div>
        </Space>
      )}
    </Card>
  );
}
