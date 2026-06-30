/**
 * Typed i18n resources.
 *
 * Augments react-i18next so `t()` keys are checked against the zh bundle: a
 * typo or missing key is a compile error, not a silent fallback string.
 */

import 'react-i18next';
import type { zh } from './locales/zh.js';

declare module 'react-i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common';
    resources: typeof zh;
  }
}
