/**
 * slugify() unit tests — the form auto-slug feature relies on these rules.
 */
import { describe, it, expect } from 'vitest';
import { slugify } from './slugify.js';

describe('slugify', () => {
  it('lowercases and hyphenates ascii words', () => {
    expect(slugify('My First Post')).toBe('my-first-post');
  });
  it('collapses punctuation and trims edge hyphens', () => {
    expect(slugify('  Hello, World!! ')).toBe('hello-world');
  });
  it('keeps digits', () => {
    expect(slugify('Top 10 Tips')).toBe('top-10-tips');
  });
  it('returns empty for a pure-CJK title (caller leaves field blank)', () => {
    expect(slugify('我的第一篇文章')).toBe('');
  });
  it('strips CJK but keeps embedded ascii', () => {
    expect(slugify('产品 A2 介绍')).toBe('a2');
  });
});
