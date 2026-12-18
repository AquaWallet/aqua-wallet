export { THIN_SPACE, ZERO_WIDTH_SPACE, THOUSANDS_SEPARATOR_REGEX, APPROX_GLYPH } from './constants';
export {
  formatFiat,
  formatCrypto,
  formatAmount,
  formatIntegerPart,
  formatFractionalWithThinSpace,
} from './format';
export type {
  FeeRateFormatOptions,
  FiatFormatOptions,
  CryptoFormatOptions,
  AmountFormatTarget,
  SignMode,
  SignedFormatOptions,
} from './format';

export { formatAmountInput, InputMode, mapFormattedToRawCursor } from './formatInput';
export type { FormatInputResult } from './formatInput';
