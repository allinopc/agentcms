/**
 * Order detail page.
 *
 * Shows one order's full record plus its payment history, and lets a
 * customer-service admin set a remark and (for pending/failed orders) confirm
 * or close it. Reuses the existing order mutations; the GET /:id endpoint
 * returns the order with its payments array.
 */

import { useState, useEffect } from 'react';
import {
  Card,
  Descriptions,
  Tag,
  Table,
  Button,
  Space,
  Input,
  Spin,
  Result,
  Popconfirm,
  message,
} from 'antd';
import { useParams, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  useOrder,
  useConfirmOrder,
  useCloseOrder,
  useSetOrderRemark,
} from './useOrders.js';
import { ORDER_STATUS, statusMeta } from '../../lib/statusLabels.js';
import type { OrderPayment } from './api.js';

function formatAmount(cents: number, currency: string): string {
  return `${(cents / 100).toFixed(2)} ${currency}`;
}

export function OrderDetailPage() {
  const { t } = useTranslation(['orders', 'common']);
  const { id } = useParams<{ id: string }>();
  const { data: order, isLoading, isError, refetch } = useOrder(id);
  const confirmOrder = useConfirmOrder();
  const closeOrder = useCloseOrder();
  const setRemark = useSetOrderRemark();
  const [remarkText, setRemarkText] = useState('');

  useEffect(() => {
    if (order) setRemarkText(order.remark ?? '');
  }, [order]);

  // A settled-but-errored query (bad id, network) leaves data undefined; show a
  // recoverable error instead of an infinite spinner.
  if (isError) {
    return (
      <Card title={t('orders:detailTitle')}>
        <Result
          status="error"
          title={t('common:loadFailed')}
          extra={
            <Button onClick={() => void refetch()}>{t('common:retry')}</Button>
          }
        />
      </Card>
    );
  }

  if (isLoading || !order) {
    return (
      <Card title={t('orders:detailTitle')}>
        <Spin data-testid="order-loading" />
      </Card>
    );
  }

  const canAct = order.status === 'pending' || order.status === 'failed';
  const meta = statusMeta(ORDER_STATUS, order.status);

  function onSaveRemark() {
    if (!id) return;
    setRemark.mutate(
      { orderId: id, remark: remarkText },
      {
        onSuccess: () => message.success(t('orders:remarkSaved')),
        onError: (err: unknown) =>
          message.error(
            err instanceof Error ? err.message : t('orders:remarkFailed'),
          ),
      },
    );
  }

  const paymentColumns = [
    { title: t('orders:payPlatform'), dataIndex: 'platform', key: 'platform' },
    {
      title: t('orders:payTxn'),
      dataIndex: 'platformTxnId',
      key: 'platformTxnId',
      render: (v: string | null) => (v ? <code>{v}</code> : '—'),
    },
    {
      title: t('orders:amount'),
      key: 'amount',
      render: (_: unknown, p: OrderPayment) =>
        formatAmount(p.amountCents, p.currency),
    },
    {
      title: t('common:status'),
      dataIndex: 'status',
      key: 'status',
      render: (s: string) => <Tag>{s}</Tag>,
    },
    {
      title: t('orders:paidAt'),
      dataIndex: 'paidAt',
      key: 'paidAt',
      render: (v: string | null) => (v ? new Date(v).toLocaleString() : '—'),
    },
  ];

  return (
    <Space direction="vertical" style={{ width: '100%' }} size="large">
      <Card
        title={
          <Space>
            <Link to="/orders">{t('orders:title')}</Link>
            <span>/ {order.orderNo}</span>
          </Space>
        }
        extra={
          canAct ? (
            <Space>
              {order.status === 'pending' && (
                <Popconfirm
                  title={t('orders:confirmPrompt')}
                  onConfirm={() => id && confirmOrder.mutate(id)}
                >
                  <Button type="primary" data-testid="detail-confirm-order">
                    {t('orders:confirm')}
                  </Button>
                </Popconfirm>
              )}
              <Popconfirm
                title={t('orders:closePrompt')}
                onConfirm={() => id && closeOrder.mutate(id)}
              >
                <Button danger data-testid="detail-close-order">
                  {t('orders:close')}
                </Button>
              </Popconfirm>
            </Space>
          ) : null
        }
      >
        <Descriptions column={1} bordered size="small">
          <Descriptions.Item label={t('orders:orderNo')}>
            <code>{order.orderNo}</code>
          </Descriptions.Item>
          <Descriptions.Item label={t('common:status')}>
            <Tag color={meta.color} data-testid="detail-order-status">
              {meta.label}
            </Tag>
          </Descriptions.Item>
          <Descriptions.Item label={t('orders:product')}>
            {order.productName}
          </Descriptions.Item>
          <Descriptions.Item label={t('orders:amount')}>
            {formatAmount(order.amountCents, order.currency)}
          </Descriptions.Item>
          <Descriptions.Item label={t('orders:user')}>
            <Link to={`/users/${order.userId}`} data-testid="detail-order-user">
              {order.userId}
            </Link>
          </Descriptions.Item>
          <Descriptions.Item label={t('common:created')}>
            {new Date(order.createdAt).toLocaleString()}
          </Descriptions.Item>
          <Descriptions.Item label={t('orders:paidAt')}>
            {order.paidAt ? new Date(order.paidAt).toLocaleString() : '—'}
          </Descriptions.Item>
        </Descriptions>

        <Space direction="vertical" style={{ width: '100%', marginTop: 16 }}>
          <span>{t('orders:remark')}</span>
          <Input.TextArea
            rows={2}
            value={remarkText}
            onChange={(e) => setRemarkText(e.target.value)}
            data-testid="order-remark-input"
          />
          <Button
            onClick={onSaveRemark}
            loading={setRemark.isPending}
            data-testid="save-remark"
          >
            {t('orders:saveRemark')}
          </Button>
        </Space>
      </Card>

      <Card title={t('orders:payments')}>
        <Table<OrderPayment>
          rowKey="id"
          size="small"
          dataSource={order.payments}
          columns={paymentColumns}
          pagination={false}
          locale={{ emptyText: t('orders:noPayments') }}
        />
      </Card>
    </Space>
  );
}
