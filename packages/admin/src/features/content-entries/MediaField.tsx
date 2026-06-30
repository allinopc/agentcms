/**
 * Media (image) field input for content forms.
 *
 * A content model "media" field stores a URL string. Rather than make the user
 * paste a URL by hand, this control uploads a chosen file via the existing media
 * API and stores the returned URL as the field value, showing a thumbnail
 * preview. Controlled via `value`/`onChange` so it drops into an AntD Form.Item
 * like any input.
 *
 * ponytail: image preview + upload only — no gallery picker / crop / multi-file.
 * Add a "choose from media library" path when users ask for reuse across posts.
 */

import { useState } from 'react';
import { Button, Input, Space, Image, message } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import { useSessionStore } from '../../store/session.js';
import { uploadMedia } from '../media/api.js';

interface MediaFieldProps {
  value?: string;
  onChange?: (value: string) => void;
  ariaLabel?: string;
}

export function MediaField({ value, onChange, ariaLabel }: MediaFieldProps) {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);
  const [uploading, setUploading] = useState(false);

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset the input so picking the same file twice still fires onChange.
    e.target.value = '';
    if (!file) return;
    if (!token || !siteId) {
      message.error('请先选择站点');
      return;
    }
    setUploading(true);
    try {
      const asset = await uploadMedia(token, siteId, file);
      onChange?.(asset.url);
    } catch (err) {
      message.error(err instanceof Error ? err.message : '上传失败');
    } finally {
      setUploading(false);
    }
  }

  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      {value ? (
        <Image
          src={value}
          alt={ariaLabel ?? '已选图片'}
          style={{ maxHeight: 120, maxWidth: 200, objectFit: 'contain' }}
        />
      ) : null}
      <Space.Compact style={{ width: '100%' }}>
        {/* URL is still editable by hand for non-image media or external links. */}
        <Input
          value={value ?? ''}
          onChange={(ev) => onChange?.(ev.target.value)}
          placeholder="图片地址，或点右侧上传"
          aria-label={ariaLabel}
        />
        <Button loading={uploading} icon={<UploadOutlined />}>
          <label style={{ cursor: 'pointer' }}>
            上传
            <input
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={onPick}
            />
          </label>
        </Button>
      </Space.Compact>
    </Space>
  );
}
