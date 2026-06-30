/**
 * Content entry data validation (shared by server + admin).
 *
 * Validates a content entry's `data` object against a content model's field
 * definitions: required fields must be present, values must match the field
 * type, and unknown keys (not declared on the model) are rejected. This is the
 * single source of truth so the admin form and the backend agree.
 *
 * Type checks are intentionally permissive about representation (e.g. a date is
 * accepted as an ISO string; a number rejects NaN) — phase 1 stores values in
 * JSONB and does not coerce.
 */

import { ContentFieldType } from './enums.js';
import type { ContentFieldDefinition } from './content-fields.js';

export interface DataValidationError {
  /** Field key the error concerns, or '*' for object-level errors. */
  key: string;
  code:
    | 'not_an_object'
    | 'required'
    | 'type_mismatch'
    | 'unknown_field'
    | 'invalid_option';
  message: string;
}

export interface DataValidationResult {
  ok: boolean;
  errors: DataValidationError[];
}

/** Returns true when `value` matches the declared field `type`. */
function matchesType(type: string, value: unknown): boolean {
  switch (type) {
    case ContentFieldType.Text:
    case ContentFieldType.RichText:
    case ContentFieldType.Media:
    case ContentFieldType.Select:
    case ContentFieldType.Relation:
      return typeof value === 'string';
    case ContentFieldType.Number:
      return typeof value === 'number' && !Number.isNaN(value);
    case ContentFieldType.Boolean:
      return typeof value === 'boolean';
    case ContentFieldType.Date:
      // Accept an ISO-ish date string or epoch millis.
      if (typeof value === 'number') return !Number.isNaN(value);
      return (
        typeof value === 'string' && !Number.isNaN(new Date(value).getTime())
      );
    case ContentFieldType.Json:
      // Any JSON value is acceptable, including objects/arrays.
      return value !== undefined;
    default:
      return false;
  }
}

/**
 * Validates `data` against the model's `fields`.
 *
 * A field value of `undefined` or `null` counts as absent: it fails when the
 * field is required, and is skipped (not type-checked) when optional.
 */
export function validateContentData(
  fields: ContentFieldDefinition[],
  data: unknown,
): DataValidationResult {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return {
      ok: false,
      errors: [
        { key: '*', code: 'not_an_object', message: 'data must be an object' },
      ],
    };
  }

  const errors: DataValidationError[] = [];
  const record = data as Record<string, unknown>;
  const known = new Set(fields.map((f) => f.key));

  // Unknown keys.
  for (const key of Object.keys(record)) {
    if (!known.has(key)) {
      errors.push({
        key,
        code: 'unknown_field',
        message: `unknown field "${key}"`,
      });
    }
  }

  for (const field of fields) {
    const value = record[field.key];
    const absent = value === undefined || value === null;

    if (absent) {
      if (field.required) {
        errors.push({
          key: field.key,
          code: 'required',
          message: `field "${field.key}" is required`,
        });
      }
      continue;
    }

    if (!matchesType(field.type, value)) {
      errors.push({
        key: field.key,
        code: 'type_mismatch',
        message: `field "${field.key}" must be of type ${field.type}`,
      });
      continue;
    }

    // Select values must be one of the declared options.
    if (
      field.type === ContentFieldType.Select &&
      Array.isArray(field.options) &&
      !field.options.includes(value as string)
    ) {
      errors.push({
        key: field.key,
        code: 'invalid_option',
        message: `field "${field.key}" must be one of: ${field.options.join(', ')}`,
      });
    }
  }

  return { ok: errors.length === 0, errors };
}
