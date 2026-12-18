import * as fs from 'fs';
import * as path from 'path';
import { AQUA_ANKARA_PROD_API_URL } from '../../../src/config/urls';
import en from '../../../src/i18n/locales/en.json';
import { getCurrencyFormat } from '../../../src/services/utils/helpers';
import { CurrencyCode } from '../../../src/services/utils/types';

const ROOT = path.resolve(__dirname, '..', '..', '..');

const EXPECTED = {
  ankaraBaseUrl: AQUA_ANKARA_PROD_API_URL,
  currency: CurrencyCode.USD,
  ...getCurrencyFormat(CurrencyCode.USD),
  title: en.bitcoinPrice,
};

/** Only Android draws the Lock Screen's update line; the widget fills `{time}` in natively. */
const EXPECTED_ANDROID = {
  ...EXPECTED,
  updated: en.priceWidgetUpdated.replace('{{time}}', '{time}'),
};

function readFallback(
  file: string,
  start: string,
  end: string,
  fields: string[],
): Record<string, unknown> {
  const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`${file}: fallback block start not found`);
  // Bounded, or a later literal (e.g. in PriceSeries.sample) could match.
  const to = source.indexOf(end, from);
  if (to < 0) throw new Error(`${file}: fallback block end not found`);
  const block = source.slice(from, to);
  return Object.fromEntries(
    fields.map(field => {
      const match = block.match(new RegExp(`\\b${field}\\s*[:=]\\s*("[^"]*"|true|false|\\d+)`));
      if (!match) throw new Error(`${file}: no literal for "${field}" in the fallback block`);
      return [field, JSON.parse(match[1])];
    }),
  );
}

it('the Android fallback matches the app config', () => {
  const fallback = readFallback(
    'android/app/src/main/java/io/aquawallet/widget/price/PriceWidgetData.kt',
    'val fallback = PriceWidgetConfig(',
    '\n        )\n',
    Object.keys(EXPECTED_ANDROID),
  );
  expect(fallback).toStrictEqual(EXPECTED_ANDROID);
});

it('the iOS fallback matches the app config', () => {
  const fallback = readFallback(
    'ios/AquaPriceWidget/PriceWidgetData.swift',
    'static let fallback = PriceWidgetConfig(',
    '\n  )\n',
    Object.keys(EXPECTED),
  );
  expect(fallback).toStrictEqual(EXPECTED);
});
