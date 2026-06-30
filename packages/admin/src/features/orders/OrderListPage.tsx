/**
 * Order management page.
 *
 * Lists the active site's orders with a status filter and inline actions:
 * manual payment confirmation (pending → paid + entitlement grant) and close
 * (pending/failed → closed). Both are guarded by a Popconfirm since they are
 * non-reversible state transitions.
 */

import { Table, Tag, Card, Empty, Select, Space, Button, Popconfirm, message } from 'antd';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useSessionStore } from '../../store/session.js';
import { useOrders, useConfirmOrder, useCloseOrder } from './useOrders.js';
import { ORDER_STATUS, statusMeta } from '../../lib/statusLabels.js';
import type { Order } from './api.js';

function formatAmount(cents: number, currency: string): string {
  return `${(cents / 100).toFixed(2)} ${currency}`;
}

export function OrderListPage() {
  const { t } = useTranslation(['orders', 'common']);
  const currentSiteId = useSessionStore((s) => s.currentSiteId);
  const [status, setStatus] = useState('');
  const { data, isLoading } = useOrders(status || undefined);
  const confirmOrder = useConfirmOrder();
  const closeOrder = useCloseOrder();

  const statusFilters = [
    { value: '', label: t('orders:allStatuses') },
    { value: 'pending', label: t('orders:statusPending') },
    { value: 'paid', label: t('orders:statusPaid') },
    { value: 'closed', label: t('orders:statusClosed') },
    { value: 'failed', label: t('orders:statusFailed') },
    { value: 'refunded', label: t('orders:statusRefunded') },
  ];

  if (!currentSiteId) {
    return (
      <Card title={t('orders:title')}>
        <Empty description={t('orders:selectSite')} />
      </Card>
    );
  }

  function onConfirm(orderId: string) {
    confirmOrder.mutate(orderId, {
      onSuccess: () => message.success(t('orders:orderConfirmed')),
      onError: (err: unknown) =>
        message.error(
          err instanceof Error ? err.message : t('orders:confirmFailed'),
        ),
    });
  }

  function onClose(orderId: string) {
    closeOrder.mutate(orderId, {
      onSuccess: () => message.success(t('orders:orderClosed')),
      onError: (err: unknown) =>
        message.error(
          err instanceof Error ? err.message : t('orders:closeFailed'),
        ),
    });
  }

  const columns = [
    {
      title: t('orders:orderNo'),
      dataIndex: 'orderNo',
      key: 'orderNo',
      render: (orderNo: string, o: Order) => (
        <Link to={`/orders/${o.id}`} data-testid="order-no">
          <code>{orderNo}</code>
        </Link>
      ),
    },
    { title: t('orders:product'), dataIndex: 'productName', key: 'productName' },
    {
      title: t('orders:amount'),
      key: 'amount',
      render: (_: unknown, o: Order) => formatAmount(o.amountCents, o.currency),
    },
    {
      title: t('common:status'),
      dataIndex: 'status',
      key: 'status',
      render: (s: string) => {
        const meta = statusMeta(ORDER_STATUS, s);
        return <Tag color={meta.color}>{meta.label}</Tag>;
      },
    },
    {
      title: t('common:created'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (iso: string) => new Date(iso).toLocaleString(),
    },
    {
      title: t('common:actions'),
      key: 'actions',
      render: (_: unknown, o: Order) => {
        if (o.status !== 'pending' && o.status !== 'failed') return null;
        return (
          <Space>
            {o.status === 'pending' && (
              <Popconfirm
                title={t('orders:confirmPrompt')}
                onConfirm={() => onConfirm(o.id)}
              >
                <Button type="link" data-testid="confirm-order">
                  {t('orders:confirm')}
                </Button>
              </Popconfirm>
            )}
            <Popconfirm
              title={t('orders:closePrompt')}
              onConfirm={() => onClose(o.id)}
            >
              <Button type="link" danger data-testid="close-order">
                {t('orders:close')}
              </Button>
            </Popconfirm>
          </Space>
        );
      },
    },
  ];

  return (
    <Card
      title={t('orders:title')}
      extra={
        <Select
          value={status}
          onChange={setStatus}
          options={statusFilters}
          style={{ width: 160 }}
          data-testid="order-status-filter"
        />
      }
    >
      <Table<Order>
        rowKey="id"
        loading={isLoading}
        dataSource={data?.items ?? []}
        columns={columns}
        pagination={false}
      />
    </Card>
  );
}
