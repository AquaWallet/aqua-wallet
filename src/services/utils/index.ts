export { utilsService } from './UtilsService';

// Currency types and data
export { CurrencyCode, type FormatRules, type CurrencyInfo } from './types';

export { FIAT_CURRENCIES } from './currencies.data';
export {
  getCurrencyInfo,
  getCurrencyFormat,
  getCurrencyIsoCodes,
  getCurrencyForRegion,
} from './helpers';
export { applyFiatNumpadKey } from './numpadInput';

// Format
export {
  THIN_SPACE,
  ZERO_WIDTH_SPACE,
  APPROX_GLYPH,
  InputMode,
  mapFormattedToRawCursor,
} from './format';
export type {
  FiatFormatOptions,
  CryptoFormatOptions,
  AmountFormatTarget,
  FormatInputResult,
  SignMode,
} from './format';

// Units - types and constants only (functions via utilsService.units.*)
export { DisplayUnit, DISPLAY_UNIT_CONFIG, DISPLAY_UNITS } from './units';

export type { DisplayUnitConfig } from './units';

export * from './useUtils';
export * from './hooks';

// Parse - functions via utilsService.parse.*
