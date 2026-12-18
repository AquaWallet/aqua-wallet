import { useTranslation } from 'react-i18next';
import { isRTLLanguageCode } from './index';

// react-i18next's `useTranslation(ns, props)` defaults `props` to a fresh `{}` when omitted,
// which busts its internal memoization and re-subscribes its i18n listener on every render (not
// just mount/unmount) — costly now that this hook runs inside list rows. Passing a stable object
// keeps that subscription — and the listener it attaches — alive across renders.
const STABLE_TRANSLATION_OPTIONS = {};

/**
 * Whether the active language reads right-to-left. Reactive to language changes
 * (via the same subscription `useTranslation()` already holds) — no
 * `I18nManager`/native reload involved, so this can be read at any time.
 */
export function useIsRTL(): boolean {
  const { i18n } = useTranslation(undefined, STABLE_TRANSLATION_OPTIONS);
  return isRTLLanguageCode(i18n.language);
}
