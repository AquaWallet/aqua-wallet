/**
 * i18n initialization (i18next + react-i18next).
 *
 * English-only baseline for now; other locales are a near-mechanical copy later.
 *
 * The active language is driven by the persisted `languageCode` app setting via
 * <I18nSync />. Until the user picks one, that setting defaults to the phone's language.
 */
import { I18nManager, Platform, Settings } from 'react-native';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from './locales/en.json';
import es from './locales/es.json';
import pt from './locales/pt.json';
import bg from './locales/bg.json';
import sq from './locales/sq.json';
import ar from './locales/ar.json';
import ca from './locales/ca.json';
import zh from './locales/zh.json';
import fr from './locales/fr.json';
import de from './locales/de.json';
import it from './locales/it.json';
import pl from './locales/pl.json';
import sr from './locales/sr.json';
import ja from './locales/ja.json';

export const defaultNS = 'translation';

/** Key of a string in en.json — for constants that carry a key instead of copy. */
export type TranslationKey = keyof typeof en;

export const resources = {
  en: { translation: en },
  es: { translation: es },
  pt: { translation: pt },
  bg: { translation: bg },
  sq: { translation: sq },
  ar: { translation: ar },
  ca: { translation: ca },
  zh: { translation: zh },
  fr: { translation: fr },
  de: { translation: de },
  it: { translation: it },
  pl: { translation: pl },
  sr: { translation: sr },
  ja: { translation: ja },
} as const;

export function deviceLocale(): string | undefined {
  return (
    I18nManager.getConstants().localeIdentifier ?? Intl.DateTimeFormat().resolvedOptions().locale
  );
}

// iOS keeps the Region setting apart from the language's country (en_NZ@rg=uszzzz), and Hermes'
// Intl drops everything after the @, so the full identifier is read from the user defaults.
function appleLocale(): string | undefined {
  if (Platform.OS !== 'ios') return undefined;
  const value: unknown = Settings.get('AppleLocale');
  return typeof value === 'string' ? value : undefined;
}

export function deviceCountry(): string | undefined {
  const locale = appleLocale() ?? deviceLocale();
  const country =
    locale?.match(/\brg[=-]([a-z]{2})/i)?.[1] ?? locale?.match(/[-_]([A-Z]{2})(?:[-_@]|$)/)?.[1];
  return country?.toUpperCase();
}

export function deviceLanguageCode(): keyof typeof resources {
  const language = deviceLocale()?.slice(0, 2).toLowerCase();
  return language && language in resources ? (language as keyof typeof resources) : 'en';
}

void i18n.use(initReactI18next).init({
  resources,
  lng: deviceLanguageCode(),
  fallbackLng: 'en',
  defaultNS,
  // Deterministic CLDR plural rules; the modern scheme (`key_one`/`key_other`).
  compatibilityJSON: 'v4',
  interpolation: {
    // React Native has no XSS sink; HTML-escaping would corrupt copy (&, <, quotes).
    escapeValue: false,
  },
  // Missing/null values resolve to '' (string) rather than null — keeps t() typed `string`.
  returnNull: false,
  // Resources are bundled, so initialize synchronously: the first render already has its language,
  // and the bound `t` works immediately after init without an init callback.
  initAsync: false,
  react: {
    // No Suspense gate — the instance is initialized before the first render.
    useSuspense: false,
  },
});

export default i18n;

/**
 * Apply a language to the i18next instance. No-op when it's already active —
 * safe to call from both app init (appService) and runtime reactivity (<I18nSync />).
 */
export async function applyLanguage(languageCode: string): Promise<void> {
  if (i18n.language !== languageCode) {
    await i18n.changeLanguage(languageCode);
  }
}

/**
 * Languages that read right-to-left. Only `ar` is wired into `resources` today;
 * extend this set if `he`/`fa`/`ur` (locale files already exist) get wired in later.
 */
const RTL_LANGUAGE_CODES: ReadonlySet<string> = new Set(['ar']);

export function isRTLLanguageCode(languageCode: string): boolean {
  return RTL_LANGUAGE_CODES.has(languageCode);
}

/**
 * Bound `t` for non-React code (services, Alert.alert, error mappers).
 * Reflects the currently active language. Call inside functions, never at module
 * scope (the instance must be initialized first).
 */
export const t: typeof i18n.t = i18n.t.bind(i18n);
