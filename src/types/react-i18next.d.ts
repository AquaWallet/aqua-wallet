/**
 * Type-safe translation keys.
 *
 * Augments react-i18next so `t('key')` (and the bound `t` from src/i18n) is
 * autocompleted and compile-checked against the keys in en.json. A typo or a
 * missing key becomes a typecheck failure.
 */
import 'react-i18next';
import type en from '../i18n/locales/en.json';

declare module 'react-i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: {
      translation: typeof en;
    };
    returnNull: false;
  }
}
