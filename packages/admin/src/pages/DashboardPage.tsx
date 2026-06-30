/**
 * Guided home / dashboard.
 *
 * The first screen after login. Instead of dumping the user into an empty
 * content table, it shows the active site and a first-run checklist that walks
 * a newcomer through the natural order: create a content type → write content
 * → connect an AI assistant. Each step's done/todo state is derived from the
 * existing list queries (model / entry / api-key counts), so it reflects real
 * progress without any new backend.
 */

import { Card, Typography, Empty, Steps, Button, Space, Spin } from 'antd';
import {
  CheckCircleTwoTone,
  AppstoreOutlined,
  FileTextOutlined,
  ApiOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAccessibleSites } from '../hooks/useAccessibleSites.js';
import { useSessionStore } from '../store/session.js';
import { useContentModels } from '../features/content-models/useContentModels.js';
import { useContentEntries } from '../features/content-entries/useContentEntries.js';
import { useApiKeyList } from '../features/api-keys/useApiKeys.js';

interface StepDef {
  done: boolean;
  icon: React.ReactNode;
  title: string;
  desc: string;
  to: string;
  cta: string;
}

export function DashboardPage() {
  const { t } = useTranslation(['home', 'nav']);
  const currentSiteId = useSessionStore((s) => s.currentSiteId);
  const { data: sites } = useAccessibleSites();
  const current = sites?.find((s) => s.id === currentSiteId);

  const { data: models, isLoading: modelsLoading } = useContentModels();
  const { data: entries } = useContentEntries();
  const { data: keys } = useApiKeyList();

  if (!currentSiteId) {
    return (
      <Card title={t('home:title')}>
        <Empty description={t('home:selectSite')} />
      </Card>
    );
  }

  const hasModel = (models?.length ?? 0) > 0;
  const hasEntry = (entries?.length ?? 0) > 0;
  const hasKey = (keys?.items?.length ?? 0) > 0;

  const steps: StepDef[] = [
    {
      done: hasModel,
      icon: <AppstoreOutlined />,
      title: t('home:stepModelTitle'),
      desc: t('home:stepModelDesc'),
      to: '/content-models/new',
      cta: t('home:stepModelCta'),
    },
    {
      done: hasEntry,
      icon: <FileTextOutlined />,
      title: t('home:stepEntryTitle'),
      desc: t('home:stepEntryDesc'),
      to: '/content/new',
      cta: t('home:stepEntryCta'),
    },
    {
      done: hasKey,
      icon: <ApiOutlined />,
      title: t('home:stepAgentTitle'),
      desc: t('home:stepAgentDesc'),
      to: '/onboarding',
      cta: t('home:stepAgentCta'),
    },
  ];

  // First not-yet-done step is the one to nudge; all done → show none active.
  const activeIndex = steps.findIndex((s) => !s.done);

  return (
    <Space direction="vertical" style={{ width: '100%' }} size="large">
      <Card>
        <Typography.Title level={4} style={{ marginTop: 0 }}>
          {t('home:welcome')}
        </Typography.Title>
        <Typography.Paragraph data-testid="current-site-name">
          {t('home:activeSite')} <strong>{current?.name ?? currentSiteId}</strong>
        </Typography.Paragraph>
      </Card>

      <Card title={t('home:checklistTitle')}>
        {modelsLoading ? (
          <Spin />
        ) : (
          <Steps
            direction="vertical"
            current={activeIndex === -1 ? steps.length : activeIndex}
            items={steps.map((s) => ({
              title: s.title,
              status: s.done ? 'finish' : undefined,
              icon: s.done ? (
                <CheckCircleTwoTone twoToneColor="#52c41a" />
              ) : (
                s.icon
              ),
              description: (
                <Space direction="vertical">
                  <span>{s.desc}</span>
                  {!s.done && (
                    <Link to={s.to}>
                      <Button type="primary" size="small">
                        {s.cta}
                      </Button>
                    </Link>
                  )}
                </Space>
              ),
            }))}
          />
        )}
        {activeIndex === -1 && (
          <Typography.Paragraph type="success" style={{ marginTop: 16 }}>
            {t('home:allDone')}
          </Typography.Paragraph>
        )}
      </Card>
    </Space>
  );
}
