import type { TranslationKey } from '../../i18n';

export interface FormatRules {
  symbol: string;
  isSymbolLeading: boolean;
  thousandsSeparator: string;
  decimalSeparator: string;
  decimalPlaces: number;
}

export interface CurrencyMeta {
  displayNameKey: TranslationKey;
  countryCode: string;
}

export interface CurrencyInfo {
  code: CurrencyCode;
  format: FormatRules;
  meta: CurrencyMeta;
}

export enum CurrencyCode {
  USD = 'USD',
  EUR = 'EUR',
  CAD = 'CAD',
  MYR = 'MYR',
  NGN = 'NGN',
  NZD = 'NZD',
  ZAR = 'ZAR',
  GBP = 'GBP',
  CHF = 'CHF',
  AUD = 'AUD',
  BRL = 'BRL',
  CNY = 'CNY',
  CZK = 'CZK',
  DKK = 'DKK',
  HKD = 'HKD',
  ILS = 'ILS',
  INR = 'INR',
  JPY = 'JPY',
  MXN = 'MXN',
  NOK = 'NOK',
  PLN = 'PLN',
  RUB = 'RUB',
  SEK = 'SEK',
  SGD = 'SGD',
  THB = 'THB',
  TRY = 'TRY',
  VND = 'VND',
}
