/**
 * Site-user detail page.
 *
 * Shows a single end user's profile and status with an enable/disable action,
 * plus a membership section (Phase 3): the derived status, the user's
 * membership records, a control to grant a plan, and per-record cancel.
 */

import {
  Card,
  Descriptions,
  Tag,
  Button,
  Spin,
  Empty,
  Popconfirm,
  Table,
  Select,
  Space,
  message,
} from 'antd';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useFrontendUser, useSetUserStatus } from './useUsers.js';
import {
  useMembershipPlans,
  useGrantMembership,
  useCancelMembership,
} from '../membership/useMembership.js';
import type { MembershipRecord } from '../membership/api.js';
import {
  USER_STATUS,
  MEMBERSHIP_STATUS,
  statusMeta,
} from '../../lib/statusLabels.js';

export function UserDetailPage() {
  const { t } = useTranslation(['userDetail', 'common']);
  const { id } = useParams<{ id: string }>();
  const { data: user, isLoading } = useFrontendUser(id);
  const setUserStatus = useSetUserStatus();
  const { data: plansData } = useMembershipPlans();
  const grant = useGrantMembership();
  const cancel = useCancelMembership();
  const [selectedPlan, setSelectedPlan] = useState<string | undefined>();

  if (isLoading || !user) {
    return (
      <Card title={t('userDetail:title')}>
        <Spin data-testid="user-loading" />
      </Card>
    );
  }

  const disable = user.status !== 'disabled';
  const plans = plansData?.items ?? [];
  const planName = (planId: string) =>
    plans.find((p) => p.id === planId)?.name ?? planId;

  function onGrant() {
    if (!selectedPlan || !user) return;
    grant.mutate(
      { userId: user.id, planId: selectedPlan },
      {
        onSuccess: () => {
          message.success(t('userDetail:membershipGranted'));
          setSelectedPlan(undefined);
        },
        onError: (err: unknown) => {
          message.error(
            err instanceof Error ? err.message : t('userDetail:grantFailed'),
          );
        },
      },
    );
  }

  const membershipColumns = [
    {
      title: t('userDetail:plan'),
      dataIndex: 'planId',
      key: 'planId',
      render: (planId: string) => (
        <span data-testid="membership-plan">{planName(planId)}</span>
      ),
    },
    {
      title: t('userDetail:start'),
      dataIndex: 'startAt',
      key: 'startAt',
      render: (v: string) => new Date(v).toLocaleDateString(),
    },
    {
      title: t('userDetail:end'),
      dataIndex: 'endAt',
      key: 'endAt',
      render: (v: string | null) =>
        v ? new Date(v).toLocaleDateString() : t('userDetail:noExpiry'),
    },
    {
      title: t('userDetail:cancelled'),
      dataIndex: 'cancelledAt',
      key: 'cancelledAt',
      render: (v: string | null) =>
        v ? new Date(v).toLocaleDateString() : '—',
    },
    {
      title: t('userDetail:action'),
      key: 'action',
      render: (_: unknown, m: MembershipRecord) =>
        m.cancelledAt ? null : (
          <Popconfirm
            title={t('userDetail:cancelMembership')}
            okText={t('common:yes')}
            cancelText={t('common:no')}
            onConfirm={() =>
              cancel.mutate({ userId: user.id, membershipId: m.id })
            }
          >
            <Button size="small" danger data-testid="cancel-membership">
              {t('userDetail:cancel')}
            </Button>
          </Popconfirm>
        ),
    },
  ];

  return (
    <Card
      title={user.nickname || user.email || user.phone || t('userDetail:fallbackTitle')}
      extra={
        <Popconfirm
          title={
            disable
              ? t('userDetail:disablePrompt')
              : t('userDetail:enablePrompt')
          }
          onConfirm={() => setUserStatus.mutate({ userId: user.id, disable })}
          okText={t('common:yes')}
          cancelText={t('common:no')}
        >
          <Button danger={disable} data-testid="detail-toggle-status">
            {disable ? t('common:disable') : t('common:enable')}
          </Button>
        </Popconfirm>
      }
    >
      <Descriptions column={1} bordered size="small">
        <Descriptions.Item label={t('common:status')}>
          <Tag
            color={statusMeta(USER_STATUS, user.status).color}
            data-testid="detail-user-status"
          >
            {statusMeta(USER_STATUS, user.status).label}
          </Tag>
        </Descriptions.Item>
        <Descriptions.Item label={t('userDetail:email')}>
          {user.email ?? '—'}
        </Descriptions.Item>
        <Descriptions.Item label={t('userDetail:phone')}>
          {user.phone ?? '—'}
        </Descriptions.Item>
        <Descriptions.Item label={t('userDetail:username')}>
          {user.username ?? '—'}
        </Descriptions.Item>
        <Descriptions.Item label={t('userDetail:lastLogin')}>
          {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : '—'}
        </Descriptions.Item>
        <Descriptions.Item label={t('userDetail:registered')}>
          {new Date(user.createdAt).toLocaleString()}
        </Descriptions.Item>
      </Descriptions>

      <div style={{ marginTop: 24 }} data-testid="user-memberships">
        <Space
          style={{
            width: '100%',
            justifyContent: 'space-between',
            marginBottom: 12,
          }}
        >
          <h3 style={{ margin: 0 }}>
            {t('userDetail:memberships')}{' '}
            <Tag
              color={statusMeta(MEMBERSHIP_STATUS, user.membershipStatus).color}
              data-testid="membership-status"
            >
              {statusMeta(MEMBERSHIP_STATUS, user.membershipStatus).label}
            </Tag>
          </h3>
          <Space>
            <Select
              placeholder={t('userDetail:selectPlan')}
              style={{ width: 200 }}
              value={selectedPlan}
              onChange={setSelectedPlan}
              data-testid="grant-plan-select"
              options={plans
                .filter((p) => p.enabled)
                .map((p) => ({ value: p.id, label: p.name }))}
            />
            <Button
              type="primary"
              disabled={!selectedPlan}
              loading={grant.isPending}
              onClick={onGrant}
              data-testid="grant-membership"
            >
              {t('userDetail:grant')}
            </Button>
          </Space>
        </Space>

        {user.memberships.length === 0 ? (
          <Empty description={t('userDetail:noRecords')} />
        ) : (
          <Table<MembershipRecord>
            rowKey="id"
            dataSource={user.memberships}
            columns={membershipColumns}
            pagination={false}
            size="small"
          />
        )}
      </div>
    </Card>
  );
}
