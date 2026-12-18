import { FIAT_CURRENCIES } from './currencies.data';
import { CurrencyCode, CurrencyInfo, FormatRules } from './types';

export function getCurrencyInfo(currency: CurrencyCode): CurrencyInfo {
  return FIAT_CURRENCIES[currency];
}

export function getCurrencyFormat(currency: CurrencyCode): FormatRules {
  return FIAT_CURRENCIES[currency].format;
}

export function getCurrencyIsoCodes(): string[] {
  const codes = new Set<string>();
  for (const currency of Object.values(FIAT_CURRENCIES)) {
    codes.add(currency.meta.countryCode);
  }
  return Array.from(codes);
}

const REGION_TO_CURRENCY: Partial<Record<string, CurrencyCode>> = {
  MX: CurrencyCode.MXN,
  US: CurrencyCode.USD,
};

export function getCurrencyForRegion(regionIso: string): CurrencyCode | null {
  return REGION_TO_CURRENCY[regionIso] ?? null;
}
