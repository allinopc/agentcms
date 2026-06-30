/**
 * Content model field-definition validation (shared by server + admin).
 *
 * Phase-1 supports 9 field types (see `ContentFieldType`). This module is the
 * single source of truth for validating a model's `fields` array so the admin
 * form and the backend reject the same payloads. It performs structural checks
 * only — it does not resolve relation targets against the database (the server
 * does that separately when it has db access).
 */

import { ContentFieldType } from './enums.js';

/** A single field definition in a content model. */
export interface ContentFieldDefinition {
  key: string;
  label: string;
  type: string;
  required?: boolean;
  /** select: allowed option values. */
  options?: string[];
  /** relation: target content model id. */
  targetModelId?: string;
}

/** Field key: lowercase letter start, then letters/digits/underscores. */
const FIELD_KEY_RE = /^[a-z][a-z0-9_]*$/;

const VALID_TYPES = new Set<string>(Object.values(ContentFieldType));

export interface FieldValidationError {
  /** Index of the offending field in the array, or -1 for array-level errors. */
  index: number;
  /** Field key if known. */
  key?: string;
  /** Stable error code. */
  code:
    | 'not_an_array'
    | 'missing_key'
    | 'invalid_key'
    | 'duplicate_key'
    | 'missing_label'
    | 'unknown_type'
    | 'select_missing_options'
    | 'relation_missing_target';
  message: string;
}

export interface FieldValidationResult {
  ok: boolean;
  errors: FieldValidationError[];
}

/**
 * Validates an array of field definitions.
 *
 * Rules: each field needs a valid unique `key`, a non-empty `label`, and a
 * known `type`. `select` requires a non-empty `options` array; `relation`
 * requires a `targetModelId`.
 */
export function validateFieldDefinitions(
  fields: unknown,
): FieldValidationResult {
  const errors: FieldValidationError[] = [];

  if (!Array.isArray(fields)) {
    return {
      ok: false,
      errors: [
        { index: -1, code: 'not_an_array', message: 'fields must be an array' },
      ],
    };
  }

  const seen = new Set<string>();
  fields.forEach((raw, index) => {
    const field = (raw ?? {}) as Record<string, unknown>;
    const key = typeof field.key === 'string' ? field.key : '';
    const label = typeof field.label === 'string' ? field.label : '';
    const type = typeof field.type === 'string' ? field.type : '';

    if (!key) {
      errors.push({
        index,
        code: 'missing_key',
        message: `field[${index}]: key is required`,
      });
    } else if (!FIELD_KEY_RE.test(key)) {
      errors.push({
        index,
        key,
        code: 'invalid_key',
        message: `field[${index}]: key "${key}" must match ${FIELD_KEY_RE.source}`,
      });
    } else if (seen.has(key)) {
      errors.push({
        index,
        key,
        code: 'duplicate_key',
        message: `field[${index}]: duplicate key "${key}"`,
      });
    } else {
      seen.add(key);
    }

    if (!label) {
      errors.push({
        index,
        key: key || undefined,
        code: 'missing_label',
        message: `field[${index}]: label is required`,
      });
    }

    if (!VALID_TYPES.has(type)) {
      errors.push({
        index,
        key: key || undefined,
        code: 'unknown_type',
        message: `field[${index}]: unknown type "${type}"`,
      });
    }

    if (type === ContentFieldType.Select) {
      const options = field.options;
      if (!Array.isArray(options) || options.length === 0) {
        errors.push({
          index,
          key: key || undefined,
          code: 'select_missing_options',
          message: `field[${index}]: select requires a non-empty options array`,
        });
      }
    }

    if (type === ContentFieldType.Relation) {
      const target = field.targetModelId;
      if (typeof target !== 'string' || target.trim() === '') {
        errors.push({
          index,
          key: key || undefined,
          code: 'relation_missing_target',
          message: `field[${index}]: relation requires a targetModelId`,
        });
      }
    }
  });

  return { ok: errors.length === 0, errors };
}
