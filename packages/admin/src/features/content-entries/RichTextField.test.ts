/**
 * sanitizeHtml tests — the richText storage format is HTML, so this is the XSS
 * trust boundary. Verify active markup is stripped and benign formatting kept.
 */

import { describe, it, expect } from 'vitest';
import { sanitizeHtml } from './RichTextField.js';

describe('sanitizeHtml', () => {
  it('keeps benign formatting tags', () => {
    const html = '<p>hello <strong>world</strong></p><h2>t</h2><ul><li>a</li></ul>';
    expect(sanitizeHtml(html)).toBe(html);
  });

  it('strips <script> tags', () => {
    const out = sanitizeHtml('<p>ok</p><script>alert(1)</script>');
    expect(out).toBe('<p>ok</p>');
    expect(out).not.toContain('script');
  });

  it('removes inline event handlers', () => {
    const out = sanitizeHtml('<img src="/x.png" onerror="alert(1)" alt="x">');
    expect(out).not.toContain('onerror');
    expect(out).toContain('src="/x.png"');
  });

  it('drops javascript: links', () => {
    const out = sanitizeHtml('<a href="javascript:alert(1)">x</a>');
    expect(out).not.toContain('javascript:');
  });

  it('keeps http(s) and relative links/images', () => {
    expect(sanitizeHtml('<a href="https://a.com">x</a>')).toContain(
      'href="https://a.com"',
    );
    expect(sanitizeHtml('<img src="/media/x.png" alt="x">')).toContain(
      'src="/media/x.png"',
    );
  });
});
