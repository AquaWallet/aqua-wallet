import { getCountryReferenceCurrency } from '../../src/services/price/utils';
import { ExchangeRateSource } from '../../src/services/price/exchangeTypes';
import { CurrencyCode } from '../../src/services/utils/types';

describe('getCountryReferenceCurrency', () => {
  it.each([
    ['JP', CurrencyCode.JPY, ExchangeRateSource.COINGECKO],
    ['US', CurrencyCode.USD, ExchangeRateSource.BITSTAMP],
    ['FR', CurrencyCode.EUR, ExchangeRateSource.KRAKEN],
    ['RE', CurrencyCode.EUR, ExchangeRateSource.KRAKEN],
    ['CA', CurrencyCode.CAD, ExchangeRateSource.COINGECKO],
    ['jp', CurrencyCode.JPY, ExchangeRateSource.COINGECKO],
  ])('gives %s its currency %s quoted by %s', (iso, currency, source) => {
    expect(getCountryReferenceCurrency(iso)).toEqual({ currency, source });
  });

  it('gives no currency to a country whose currency AQUA does not support', () => {
    expect(getCountryReferenceCurrency('AR')).toBeNull();
  });
});
