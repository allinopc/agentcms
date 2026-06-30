/**
 * i18n bootstrap.
 *
 * Skeleton wiring for react-i18next. Chinese (zh) is the only bundled locale and
 * the default — the admin UI is Chinese by design. The machinery is in place so
 * additional locales can be added (a resource bundle + a language switcher)
 * without re-plumbing; components migrate from hardcoded strings to `t()`
 * incrementally. Importing this module once (in main.tsx) initializes i18next.
 */

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { zh } from './locales/zh.js';

export const defaultNS = 'common';

void i18n.use(initReactI18next).init({
  resources: { zh },
  lng: 'zh',
  fallbackLng: 'zh',
  defaultNS,
  interpolation: { escapeValue: false }, // React already escapes.
  returnNull: false,
});

export default i18n;
