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

// The euro area plus the states and territories that use the euro by agreement or unilaterally.
const EURO_COUNTRIES: ReadonlySet<string> = new Set([
  'AT',
  'BE',
  'BG',
  'CY',
  'DE',
  'EE',
  'ES',
  'FI',
  'FR',
  'GR',
  'HR',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'PT',
  'SI',
  'SK',
  'AD',
  'MC',
  'SM',
  'VA',
  'ME',
  'XK',
  'BL',
  'GF',
  'GP',
  'MF',
  'MQ',
  'PM',
  'RE',
  'YT',
]);

const NATIVE_BUY_FIXED_CURRENCY_REGIONS: ReadonlySet<string> = new Set(['MX', 'US']);

export function getCurrencyForCountry(countryIso: string): CurrencyCode | null {
  const iso = countryIso.toUpperCase();
  if (EURO_COUNTRIES.has(iso)) return CurrencyCode.EUR;
  const currency = Object.values(FIAT_CURRENCIES).find(info => info.meta.countryCode === iso);
  return currency?.code ?? null;
}

export function getCurrencyForRegion(regionIso: string): CurrencyCode | null {
  return NATIVE_BUY_FIXED_CURRENCY_REGIONS.has(regionIso.toUpperCase())
    ? getCurrencyForCountry(regionIso)
    : null;
}
