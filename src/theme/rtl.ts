import type { TextStyle, ViewStyle } from 'react-native';
import { useIsRTL } from '../i18n/useIsRTL';

/**
 * Yoga's per-node `direction` style resolves `flexDirection: 'row'`, `marginStart`/`marginEnd`,
 * and `start`/`end` positioning for that subtree — independent of `I18nManager`, and re-resolved
 * on every layout pass (no native reload needed, unlike `I18nManager.forceRTL`). Applying this at
 * a migrated component's own root is what makes that component RTL-aware; unmigrated components
 * simply never set it and stay LTR.
 */
export function directionStyle(isRTL: boolean): Pick<ViewStyle, 'direction'> {
  return { direction: isRTL ? 'rtl' : 'ltr' };
}

/** `directionStyle(useIsRTL())` in one call — the common case for a migrated component's root. */
export function useDirectionStyle(): Pick<ViewStyle, 'direction'> {
  return directionStyle(useIsRTL());
}

/**
 * Pins a subtree to LTR regardless of an RTL ancestor's `direction`. Apply to containers wrapping
 * wallet-critical numeric content (amount rows, seed-phrase grids) so child order never mirrors.
 */
export const FORCE_LTR_VIEW_STYLE: Pick<ViewStyle, 'direction'> = directionStyle(false);

/**
 * Pins text runs to LTR shaping regardless of the active language. `writingDirection` has no
 * Android implementation (confirmed: no ReactAndroid file consumes it, only the iOS renderer
 * does), so this alone does NOT stop Android's bidi algorithm from reordering digits inside an
 * RTL ancestor. Always pair with `forceLTRText()` on the actual string — this style is kept only
 * as a harmless reinforcement on iOS.
 */
export const FORCE_LTR_TEXT_STYLE: Pick<TextStyle, 'writingDirection'> = {
  writingDirection: 'ltr',
};

// U+2066 LEFT-TO-RIGHT ISOLATE / U+2069 POP DIRECTIONAL ISOLATE (invisible control characters —
// verified via codePointAt, not visible in a text editor). Exported separately so a composed
// render (e.g. several sibling Text nodes) can wrap the whole sequence without concatenating it
// into one string first — see AquaColoredText's colored-integers path.
export const LTR_ISOLATE_START = '⁦';
export const LTR_ISOLATE_END = '⁩';

/**
 * Wraps text in Unicode directional isolates so it renders strictly left-to-right on BOTH
 * platforms regardless of the surrounding paragraph's bidi context — a content-level fix that
 * actually works on Android, unlike the `writingDirection` style above. Use for amounts,
 * addresses, seed words, and tx ids/hashes: anything that must never visually reorder under an
 * RTL ancestor.
 */
export function forceLTRText(text: string): string {
  return `${LTR_ISOLATE_START}${text}${LTR_ISOLATE_END}`;
}
