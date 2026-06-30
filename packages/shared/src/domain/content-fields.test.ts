import { describe, it, expect } from 'vitest';
import { validateFieldDefinitions } from './content-fields.js';
import { ContentFieldType } from './enums.js';

describe('validateFieldDefinitions', () => {
  it('accepts all 9 valid field types', () => {
    const fields = [
      { key: 'title', label: 'Title', type: ContentFieldType.Text },
      { key: 'body', label: 'Body', type: ContentFieldType.RichText },
      { key: 'views', label: 'Views', type: ContentFieldType.Number },
      { key: 'featured', label: 'Featured', type: ContentFieldType.Boolean },
      { key: 'published_on', label: 'Date', type: ContentFieldType.Date },
      { key: 'cover', label: 'Cover', type: ContentFieldType.Media },
      {
        key: 'status',
        label: 'Status',
        type: ContentFieldType.Select,
        options: ['draft', 'live'],
      },
      {
        key: 'author',
        label: 'Author',
        type: ContentFieldType.Relation,
        targetModelId: 'model-1',
      },
      { key: 'meta', label: 'Meta', type: ContentFieldType.Json },
    ];
    const result = validateFieldDefinitions(fields);
    expect(result.ok).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('rejects an unknown field type', () => {
    const result = validateFieldDefinitions([
      { key: 'x', label: 'X', type: 'geo' },
    ]);
    expect(result.ok).toBe(false);
    expect(result.errors[0]!.code).toBe('unknown_type');
  });

  it('rejects duplicate field keys', () => {
    const result = validateFieldDefinitions([
      { key: 'title', label: 'A', type: ContentFieldType.Text },
      { key: 'title', label: 'B', type: ContentFieldType.Text },
    ]);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.code === 'duplicate_key')).toBe(true);
  });

  it('rejects a relation field missing targetModelId', () => {
    const result = validateFieldDefinitions([
      { key: 'author', label: 'Author', type: ContentFieldType.Relation },
    ]);
    expect(result.ok).toBe(false);
    expect(result.errors[0]!.code).toBe('relation_missing_target');
  });

  it('rejects a select field missing options', () => {
    const result = validateFieldDefinitions([
      { key: 'status', label: 'Status', type: ContentFieldType.Select },
    ]);
    expect(result.ok).toBe(false);
    expect(result.errors[0]!.code).toBe('select_missing_options');
  });

  it('rejects invalid and missing keys', () => {
    const result = validateFieldDefinitions([
      { key: '', label: 'No key', type: ContentFieldType.Text },
      { key: '1bad', label: 'Bad key', type: ContentFieldType.Text },
    ]);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.code === 'missing_key')).toBe(true);
    expect(result.errors.some((e) => e.code === 'invalid_key')).toBe(true);
  });

  it('rejects a missing label', () => {
    const result = validateFieldDefinitions([
      { key: 'title', label: '', type: ContentFieldType.Text },
    ]);
    expect(result.ok).toBe(false);
    expect(result.errors[0]!.code).toBe('missing_label');
  });

  it('rejects a non-array payload', () => {
    const result = validateFieldDefinitions({ not: 'an array' });
    expect(result.ok).toBe(false);
    expect(result.errors[0]!.code).toBe('not_an_array');
  });
});
