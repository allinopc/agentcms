/**
 * Rich-text (WYSIWYG) field for content forms, backed by TipTap.
 *
 * A richText content field stores an HTML string. This control gives a Word-like
 * toolbar (bold/italic, headings, lists, link, image) and serializes to HTML.
 *
 * SECURITY: HTML is the storage format, so it is an injection surface. We
 * sanitize with DOMPurify both on the way IN (content loaded into the editor)
 * and on the way OUT (onChange) so neither a crafted draft nor a compromised
 * source can persist active markup. The read-only renderer (RichTextView) also
 * sanitizes before dangerouslySetInnerHTML — defense in depth.
 *
 * Images are uploaded via the existing media API and inserted by URL, matching
 * MediaField; no base64 blobs are embedded in the HTML.
 *
 * ponytail: StarterKit + link + image only. Add tables/mentions/etc. when a
 * content team actually asks; every extension is bundle weight.
 */

import { useEffect } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import DOMPurify from 'dompurify';
import { Button, Space, message } from 'antd';
import {
  BoldOutlined,
  ItalicOutlined,
  OrderedListOutlined,
  UnorderedListOutlined,
  LinkOutlined,
  PictureOutlined,
} from '@ant-design/icons';
import { useSessionStore } from '../../store/session.js';
import { uploadMedia } from '../media/api.js';

/** Allowlist tuned to what the editor can produce; strips scripts/handlers. */
const SANITIZE_CONFIG = {
  ALLOWED_TAGS: [
    'p', 'br', 'strong', 'em', 's', 'code', 'pre', 'blockquote',
    'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'a', 'img', 'hr',
  ],
  ALLOWED_ATTR: ['href', 'target', 'rel', 'src', 'alt', 'title'],
  // Block javascript:/data: URLs; allow only safe schemes.
  ALLOWED_URI_REGEXP: /^(?:https?|mailto|tel|\/|#)/i,
};

/** Sanitizes an HTML string for storage/render. Exported for the view + tests. */
export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, SANITIZE_CONFIG);
}

interface RichTextFieldProps {
  value?: string;
  onChange?: (value: string) => void;
  ariaLabel?: string;
}

export function RichTextField({
  value,
  onChange,
  ariaLabel,
}: RichTextFieldProps) {
  const token = useSessionStore((s) => s.token);
  const siteId = useSessionStore((s) => s.currentSiteId);

  const editor = useEditor({
    extensions: [
      StarterKit,
      Link.configure({ openOnClick: false }),
      Image,
    ],
    content: sanitizeHtml(value ?? ''),
    onUpdate: ({ editor: e }) => {
      onChange?.(sanitizeHtml(e.getHTML()));
    },
    editorProps: {
      attributes: {
        'aria-label': ariaLabel ?? 'rich text editor',
        class: 'agentcms-richtext',
      },
    },
  });

  // Keep the editor in sync when the form resets/loads a different value
  // (e.g. switching content models). Skip when the incoming value already
  // matches to avoid clobbering the caret mid-typing.
  useEffect(() => {
    if (!editor) return;
    const incoming = sanitizeHtml(value ?? '');
    if (incoming !== editor.getHTML()) {
      editor.commands.setContent(incoming, false);
    }
  }, [value, editor]);

  if (!editor) return null;

  async function onPickImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!token || !siteId) {
      message.error('请先选择站点');
      return;
    }
    try {
      const asset = await uploadMedia(token, siteId, file);
      editor!.chain().focus().setImage({ src: asset.url }).run();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '图片上传失败');
    }
  }

  function setLink() {
    const url = window.prompt('链接地址 (http/https)：') ?? '';
    if (!url) {
      editor!.chain().focus().unsetLink().run();
      return;
    }
    editor!
      .chain()
      .focus()
      .extendMarkRange('link')
      .setLink({ href: url, target: '_blank', rel: 'noopener noreferrer' })
      .run();
  }

  const tool = (active: boolean) => (active ? 'primary' : 'default');

  return (
    <div style={{ border: '1px solid #d9d9d9', borderRadius: 6 }}>
      <Space wrap style={{ padding: 8, borderBottom: '1px solid #f0f0f0' }}>
        <Button
          size="small"
          type={tool(editor.isActive('bold'))}
          icon={<BoldOutlined />}
          onClick={() => editor.chain().focus().toggleBold().run()}
          aria-label="加粗"
        />
        <Button
          size="small"
          type={tool(editor.isActive('italic'))}
          icon={<ItalicOutlined />}
          onClick={() => editor.chain().focus().toggleItalic().run()}
          aria-label="斜体"
        />
        <Button
          size="small"
          type={tool(editor.isActive('heading', { level: 2 }))}
          onClick={() =>
            editor.chain().focus().toggleHeading({ level: 2 }).run()
          }
          aria-label="标题"
        >
          H2
        </Button>
        <Button
          size="small"
          type={tool(editor.isActive('bulletList'))}
          icon={<UnorderedListOutlined />}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          aria-label="无序列表"
        />
        <Button
          size="small"
          type={tool(editor.isActive('orderedList'))}
          icon={<OrderedListOutlined />}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          aria-label="有序列表"
        />
        <Button
          size="small"
          type={tool(editor.isActive('link'))}
          icon={<LinkOutlined />}
          onClick={setLink}
          aria-label="链接"
        />
        <Button size="small" icon={<PictureOutlined />} aria-label="插入图片">
          <label style={{ cursor: 'pointer' }}>
            图
            <input
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={onPickImage}
            />
          </label>
        </Button>
      </Space>
      <EditorContent editor={editor} style={{ padding: '8px 12px' }} />
    </div>
  );
}

/** Read-only renderer: sanitizes before injecting. Use to display stored HTML. */
export function RichTextView({ html }: { html: string }) {
  return <div dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }} />;
}
