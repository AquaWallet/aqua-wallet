/** Thin space (U+2009) - used for BTC fractional part grouping */
export const THIN_SPACE = '\u2009';

export const NON_BREAKING_SPACE = '\u00A0';

export const ZERO_WIDTH_SPACE = '\u200B';

export const THOUSANDS_SEPARATOR_REGEX = /(\d)(?=(\d{3})+(?!\d))/g;

export const REGEX_ESCAPE_PATTERN = /[.*+?^${}()|[\]\\]/g;

/** Regex for removing trailing zeros from decimal string (e.g., "0.00100000" → "0.001") */
export const TRAILING_ZEROS_REGEX = /\.?0+$/;

/** Glyph used to mark estimated/approximate amounts (see `approx` format option) */
export const APPROX_GLYPH = '≈';
