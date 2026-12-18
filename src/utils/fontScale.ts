/**
 * Caps how far the OS accessibility font-size setting can scale text/inputs.
 * Fixed-size layout elements (e.g. the seed word index column) can't grow past
 * a certain multiplier without wrapping or clipping — this bounds the input
 * range app-wide instead of hardening every component individually.
 *
 * It's applied to all text and input components.
 *
 */
export const MAX_FONT_SIZE_MULTIPLIER = 1;
