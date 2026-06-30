import { describe, it, expect } from 'vitest';
import { validateContentData } from './content-data.js';
import { ContentFieldType } from './enums.js';
import type { ContentFieldDefinition } from './content-fields.js';

const FIELDS: ContentFieldDefinition[] = [
  { key: 'title', label: 'Title', type: ContentFieldType.Text, required: true },
  { key: 'views', label: 'Views', type: ContentFieldType.Number },
  { key: 'live', label: 'Live', type: ContentFieldType.Boolean },
  { key: 'when', label: 'When', type: ContentFieldType.Date },
  {
    key: 'status',
    label: 'Status',
    type: ContentFieldType.Select,
    options: ['draft', 'live'],
  },
  { key: 'meta', label: 'Meta', type: ContentFieldType.Json },
];

describe('validateContentData', () => {
  it('accepts valid data', () => {
    const result = validateContentData(FIELDS, {
      title: 'Hello',
      views: 5,
      live: true,
      when: '2024-01-01T00:00:00.000Z',
      status: 'draft',
      meta: { a: 1 },
    });
    expect(result.ok).toBe(true);
  });

  it('accepts data with optional fields omitted', () => {
    const result = validateContentData(FIELDS, { title: 'Only title' });
    expect(result.ok).toBe(true);
  });

  it('rejects missing required field', () => {
    const result = validateContentData(FIELDS, { views: 5 });
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.code === 'required')).toBe(true);
  });

  it('rejects type mismatch', () => {
    const result = validateContentData(FIELDS, {
      title: 'ok',
      views: 'not-a-number',
    });
    expect(result.ok).toBe(false);
    expect(result.errors[0]!.code).toBe('type_mismatch');
  });

  it('rejects an unknown field', () => {
    const result = validateContentData(FIELDS, {
      title: 'ok',
      surprise: 'value',
    });
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.code === 'unknown_field')).toBe(true);
  });

  it('rejects a select value not in options', () => {
    const result = validateContentData(FIELDS, {
      title: 'ok',
      status: 'archived',
    });
    expect(result.ok).toBe(false);
    expect(result.errors[0]!.code).toBe('invalid_option');
  });

  it('rejects NaN for a number field', () => {
    const result = validateContentData(FIELDS, { title: 'ok', views: NaN });
    expect(result.ok).toBe(false);
    expect(result.errors[0]!.code).toBe('type_mismatch');
  });

  it('rejects a non-object payload', () => {
    const result = validateContentData(FIELDS, 'nope');
    expect(result.ok).toBe(false);
    expect(result.errors[0]!.code).toBe('not_an_object');
  });
});
