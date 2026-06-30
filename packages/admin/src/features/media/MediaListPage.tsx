/**
 * Media library page (Phase 5).
 *
 * Lists the active site's media as an image grid with an upload button and a
 * per-item delete guarded by a Popconfirm. Upload uses antd Upload's
 * customRequest so the file flows through the upload mutation (which sends
 * multipart form data) rather than antd's default XHR.
 */

import {
  Card,
  Empty,
  Upload,
  Button,
  Popconfirm,
  message,
  Image,
  Row,
  Col,
  Spin,
} from 'antd';
import {
  UploadOutlined,
  DeleteOutlined,
  CopyOutlined,
  FileOutlined,
} from '@ant-design/icons';
import type { UploadProps } from 'antd';
import { useTranslation } from 'react-i18next';
import { useSessionStore } from '../../store/session.js';
import { useMedia, useUploadMedia, useDeleteMedia } from './useMedia.js';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MediaListPage() {
  const { t } = useTranslation(['media', 'common']);
  const currentSiteId = useSessionStore((s) => s.currentSiteId);
  const { data, isLoading } = useMedia();
  const upload = useUploadMedia();
  const remove = useDeleteMedia();

  if (!currentSiteId) {
    return (
      <Card title={t('media:title')}>
        <Empty description={t('media:selectSite')} />
      </Card>
    );
  }

  // Route antd's upload through our mutation; never let it fire its own XHR.
  const customRequest: UploadProps['customRequest'] = (options) => {
    upload.mutate(options.file as File, {
      onSuccess: () => {
        message.success(t('media:uploaded'));
        options.onSuccess?.({});
      },
      onError: (err: unknown) => {
        const msg = err instanceof Error ? err.message : t('media:uploadFailed');
        message.error(msg);
        options.onError?.(new Error(msg));
      },
    });
  };

  const items = data?.items ?? [];

  const copyUrl = async (url: string) => {
    // Resolve relative media paths (local disk backend) to an absolute URL.
    const absolute = new URL(url, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(absolute);
      message.success(t('media:copied'));
    } catch {
      message.error(t('media:copyFailed'));
    }
  };

  return (
    <Card
      title={t('media:title')}
      extra={
        <Upload
          customRequest={customRequest}
          showUploadList={false}
        >
          <Button
            type="primary"
            icon={<UploadOutlined />}
            loading={upload.isPending}
            data-testid="upload-button"
          >
            {t('media:upload')}
          </Button>
        </Upload>
      }
    >
      {isLoading ? (
        <Spin />
      ) : items.length === 0 ? (
        <Empty description={t('media:noMedia')} />
      ) : (
        <Image.PreviewGroup>
          <Row gutter={[16, 16]}>
            {items.map((m) => {
              const isImage = m.mimeType.startsWith('image/');
              return (
                <Col key={m.id} xs={12} sm={8} md={6} lg={4}>
                  <Card
                    size="small"
                    cover={
                      isImage ? (
                        <Image
                          src={m.url}
                          alt={m.filename}
                          height={120}
                          style={{ objectFit: 'cover' }}
                        />
                      ) : (
                        <div
                          style={{
                            height: 120,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            background: '#fafafa',
                            color: '#999',
                          }}
                        >
                          <FileOutlined style={{ fontSize: 40 }} />
                        </div>
                      )
                    }
                    actions={[
                      <CopyOutlined
                        key="copy"
                        data-testid="copy-media"
                        onClick={() => void copyUrl(m.url)}
                      />,
                      <Popconfirm
                        key="del"
                        title={t('media:deletePrompt')}
                        onConfirm={() =>
                          remove.mutate(m.id, {
                            onSuccess: () => message.success(t('media:deleted')),
                            onError: (err: unknown) =>
                              message.error(
                                err instanceof Error
                                  ? err.message
                                  : t('media:deleteFailed'),
                              ),
                          })
                        }
                      >
                        <DeleteOutlined data-testid="delete-media" />
                      </Popconfirm>,
                    ]}
                  >
                    <Card.Meta
                      title={
                        <span data-testid="media-filename" title={m.filename}>
                          {m.filename}
                        </span>
                      }
                      description={formatSize(m.sizeBytes)}
                    />
                  </Card>
                </Col>
              );
            })}
          </Row>
        </Image.PreviewGroup>
      )}
    </Card>
  );
}
