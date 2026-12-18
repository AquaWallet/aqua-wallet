// -1% of fontSize
const _letterSpacingH1 = -0.5;
const _letterSpacingH2 = -0.4;
const _letterSpacingH3 = -0.3;
const _letterSpacingH4 = -0.24;
const _letterSpacingH5 = -0.2;
const _letterSpacingSubtitle = -0.18;
const _letterSpacingBody1 = -0.16;
const _letterSpacingBody2 = -0.14;
const _letterSpacingCaption1 = -0.12;
const _letterSpacingCaption2 = -0.1;

import { Platform, TextStyle } from 'react-native';

// Lining figures, tabular or proportional — a Figma text style can be used either way.
export const AquaFigureSets = {
  tabular: ['lining-nums', 'tabular-nums'] as TextStyle['fontVariant'],
  proportional: ['lining-nums', 'proportional-nums'] as TextStyle['fontVariant'],
} as const;

const _numericVariant = AquaFigureSets.tabular;

type FontMetrics = { fontSize: number; lineHeight?: number };

/**
 * Figma's `AUTO` line height and RN on iOS round Inter metrics differently, so only these four
 * sizes need an explicit iOS correction. Android keeps no explicit lineHeight to avoid clipping.
 */
const iosLineHeight = (fontSize: number, figmaLineHeight: number): FontMetrics =>
  Platform.select({
    ios: { fontSize, lineHeight: figmaLineHeight },
    default: { fontSize },
  });

// lineHeight as an explicit ratio of fontSize, mirroring how Figma stores it (a % per style).
// Only used where the ratio is confirmed against Figma (AquaAddressTypography below). A custom lineHeight
// tighter than the font's real metrics clips descenders on Android (device/font-fallback dependent,
// e.g. Samsung One UI) — the previous `ratio: 1` (lineHeight === fontSize) hit exactly this.
// AquaText separately sets `includeFontPadding: false`, which strips Android's default extra
// ascent/descent padding (reserved for diacritics) — the two are complementary, not contradictory:
// this file avoids an undersized *explicit* box, AquaText avoids an oversized *implicit* one.
const relative = (fontSize: number, ratio: number) => ({ fontSize, lineHeight: fontSize * ratio });

/**
 * Main typography styles
 */
export const AquaTypography = {
  h1: {
    fontFamily: 'Inter-Regular',
    ...iosLineHeight(50, 61),
    letterSpacing: _letterSpacingH1,
    fontVariant: _numericVariant,
  },
  h2: {
    fontFamily: 'Inter-Regular',
    ...iosLineHeight(40, 48),
    letterSpacing: _letterSpacingH2,
    fontVariant: _numericVariant,
  },
  h3: {
    fontFamily: 'Inter-Regular',
    ...relative(30, 1.21), // 36.3 in Figma
    letterSpacing: _letterSpacingH3,
    fontVariant: _numericVariant,
  },
  h4: {
    fontFamily: 'Inter-Regular',
    ...relative(24, 1.208), // 29 in Figma
    letterSpacing: _letterSpacingH4,
    fontVariant: _numericVariant,
  },
  h5: {
    fontFamily: 'Inter-Regular',
    fontSize: 20,
    letterSpacing: _letterSpacingH5,
    fontVariant: _numericVariant,
  },
  subtitle: {
    fontFamily: 'Inter-Regular',
    ...iosLineHeight(18, 22),
    letterSpacing: _letterSpacingSubtitle,
    fontVariant: _numericVariant,
  },
  body1: {
    fontFamily: 'Inter-Regular',
    ...iosLineHeight(16, 19),
    letterSpacing: _letterSpacingBody1,
    fontVariant: _numericVariant,
  },
  body2: {
    fontFamily: 'Inter-Regular',
    fontSize: 14,
    letterSpacing: _letterSpacingBody2,
    fontVariant: _numericVariant,
  },
  caption1: {
    fontFamily: 'Inter-Regular',
    fontSize: 12,
    letterSpacing: _letterSpacingCaption1,
    fontVariant: _numericVariant,
  },
  caption2: {
    fontFamily: 'Inter-Regular',
    fontSize: 10,
    letterSpacing: _letterSpacingCaption2,
    fontVariant: _numericVariant,
  },

  h1Medium: {
    fontFamily: 'Inter-Medium',
    ...iosLineHeight(50, 61),
    letterSpacing: _letterSpacingH1,
    fontVariant: _numericVariant,
  },
  h2Medium: {
    fontFamily: 'Inter-Medium',
    ...iosLineHeight(40, 48),
    letterSpacing: _letterSpacingH2,
    fontVariant: _numericVariant,
  },
  h3Medium: {
    fontFamily: 'Inter-Medium',
    ...relative(30, 1.21), // 36.3 in Figma
    letterSpacing: _letterSpacingH3,
    fontVariant: _numericVariant,
  },
  h4Medium: {
    fontFamily: 'Inter-Medium',
    ...relative(24, 1.208), // 29 in Figma
    letterSpacing: _letterSpacingH4,
    fontVariant: _numericVariant,
  },
  h5Medium: {
    fontFamily: 'Inter-Medium',
    fontSize: 20,
    letterSpacing: _letterSpacingH5,
    fontVariant: _numericVariant,
  },
  subtitleMedium: {
    fontFamily: 'Inter-Medium',
    ...iosLineHeight(18, 22),
    letterSpacing: _letterSpacingSubtitle,
    fontVariant: _numericVariant,
  },
  body1Medium: {
    fontFamily: 'Inter-Medium',
    ...iosLineHeight(16, 19),
    letterSpacing: _letterSpacingBody1,
    fontVariant: _numericVariant,
  },
  body2Medium: {
    fontFamily: 'Inter-Medium',
    fontSize: 14,
    letterSpacing: _letterSpacingBody2,
    fontVariant: _numericVariant,
  },
  caption1Medium: {
    fontFamily: 'Inter-Medium',
    fontSize: 12,
    letterSpacing: _letterSpacingCaption1,
    fontVariant: _numericVariant,
  },
  caption2Medium: {
    fontFamily: 'Inter-Medium',
    fontSize: 10,
    letterSpacing: _letterSpacingCaption2,
    fontVariant: _numericVariant,
  },

  h1SemiBold: {
    fontFamily: 'Inter-SemiBold',
    ...iosLineHeight(50, 61),
    letterSpacing: _letterSpacingH1,
    fontVariant: _numericVariant,
  },
  h2SemiBold: {
    fontFamily: 'Inter-SemiBold',
    ...iosLineHeight(40, 48),
    letterSpacing: _letterSpacingH2,
    fontVariant: _numericVariant,
  },
  h3SemiBold: {
    fontFamily: 'Inter-SemiBold',
    ...relative(30, 1.21), // 36.3 in Figma
    letterSpacing: _letterSpacingH3,
    fontVariant: _numericVariant,
  },
  h4SemiBold: {
    fontFamily: 'Inter-SemiBold',
    ...relative(24, 1.208), // 29 in Figma
    letterSpacing: _letterSpacingH4,
    fontVariant: _numericVariant,
  },
  h5SemiBold: {
    fontFamily: 'Inter-SemiBold',
    fontSize: 20,
    letterSpacing: _letterSpacingH5,
    fontVariant: _numericVariant,
  },
  subtitleSemiBold: {
    fontFamily: 'Inter-SemiBold',
    ...iosLineHeight(18, 22),
    letterSpacing: _letterSpacingSubtitle,
    fontVariant: _numericVariant,
  },
  body1SemiBold: {
    fontFamily: 'Inter-SemiBold',
    ...iosLineHeight(16, 19),
    letterSpacing: _letterSpacingBody1,
    fontVariant: _numericVariant,
  },
  body2SemiBold: {
    fontFamily: 'Inter-SemiBold',
    fontSize: 14,
    letterSpacing: _letterSpacingBody2,
    fontVariant: _numericVariant,
  },
  caption1SemiBold: {
    fontFamily: 'Inter-SemiBold',
    fontSize: 12,
    letterSpacing: _letterSpacingCaption1,
    fontVariant: _numericVariant,
  },
  caption2SemiBold: {
    fontFamily: 'Inter-SemiBold',
    fontSize: 10,
    letterSpacing: _letterSpacingCaption2,
    fontVariant: _numericVariant,
  },
} as const;

// Relaxed lineHeight (140% of fontSize) for multi-line body1/body2 paragraph copy.
// Not every body1/body2 usage needs this — most (buttons, list rows, labels) are correctly
// tight by design. Apply only where a call site already needed a manual override.
export const AquaParagraphLineHeight = {
  body1: AquaTypography.body1.fontSize * 1.4,
  body2: AquaTypography.body2.fontSize * 1.4,
} as const;

/**
 * Address typography (monospace)
 * Used for displaying crypto addresses with optional colored digits
 */
export const AquaAddressTypography = {
  /** Address/Body 1 — DS node 3637:12071 */
  // Figma also specifies ss02 (alternate character shapes) — not supported in RN fontVariant
  body2: {
    fontFamily: 'Inconsolata-Bold',
    ...relative(16, 1.25), // 125% of fontSize — confirmed against Figma
    letterSpacing: 0.64,
    fontVariant: _numericVariant,
  },
  /** Address/Caption 1 — DS node 3637:12071 */
  caption1: {
    fontFamily: 'Inconsolata-Bold',
    ...relative(14, 1.2), // 120% of fontSize
    letterSpacing: -0.12,
    fontVariant: _numericVariant,
  },
} as const;

export const AquaCreditCardTypography = {
  body1: {
    color: '#FFFFFF',
    fontFamily: 'FiraMono-Medium',
    fontWeight: '500',
    fontSize: 16,
    letterSpacing: 0.15,
  },
} as const;
