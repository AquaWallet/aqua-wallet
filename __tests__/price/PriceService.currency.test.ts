import { CurrencyCode } from '../../src/services/utils/types';
import { PriceTimeframe } from '../../src/services/price/types';

jest.mock('../../src/services/price/ExchangeRateService', () => ({
  exchangeRateService: {
    getCurrency: jest.fn(),
    usdToFiat: jest.fn(),
  },
}));
jest.mock('../../src/config/urls', () => ({
  getAnkaraBaseUrl: () => 'https://ankara.test',
  getAnkaraRequestHeaders: () => ({}),
}));

// jest.mock is hoisted above these imports, so both resolve to the mocks.
import { exchangeRateService as mockedExchangeRateService } from '../../src/services/price/ExchangeRateService';
import { priceService } from '../../src/services/price/PriceService';

const exchangeRateService = mockedExchangeRateService as unknown as {
  getCurrency: jest.Mock;
  usdToFiat: jest.Mock;
};

const NOW = Date.parse('2026-09-04T12:00:00Z');
const HOUR = 60 * 60 * 1000;

// Three rows two hours apart so the WEEK sampling (120 min) keeps them all.
const WEEK_USD = [
  { timestamp: new Date(NOW - 4 * HOUR).toISOString(), price: '100' },
  { timestamp: new Date(NOW - 2 * HOUR).toISOString(), price: '110' },
  { timestamp: new Date(NOW).toISOString(), price: '120' },
];
const DAY_FIAT = [
  { timestamp: new Date(NOW - 23 * HOUR).toISOString(), price: '90' },
  { timestamp: new Date(NOW).toISOString(), price: '96' }, // spot = 96 = 0.8 × 120
];

const jsonResponse = (body: unknown) =>
  Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);

let fetchMock: jest.Mock;

beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  priceService.clearCache();
  fetchMock = jest.fn((url: string) => {
    if (url.includes('/last-day/')) return jsonResponse(DAY_FIAT);
    if (url.includes('/last-week/')) return jsonResponse(WEEK_USD);
    return Promise.reject(new Error(`unexpected url ${url}`));
  });
  global.fetch = fetchMock as unknown as typeof fetch;
  exchangeRateService.usdToFiat.mockReset();
});

afterEach(() => {
  jest.restoreAllMocks();
});

const weekYs = () =>
  priceService.getPriceHistory(PriceTimeframe.WEEK)?.priceChartData.map(p => p.y);

describe('PriceService currency conversion for USD-only feeds', () => {
  it('scales the USD series by DAY spot ÷ newest USD row when the DAY cache is fresh', async () => {
    exchangeRateService.getCurrency.mockReturnValue(CurrencyCode.EUR);
    await priceService.refreshPriceData(PriceTimeframe.WEEK);
    expect(weekYs()).toEqual([80, 88, 96]);
    expect(exchangeRateService.usdToFiat).not.toHaveBeenCalled();
  });

  it('falls back to the Blockstream cross-rate when the DAY feed fails', async () => {
    exchangeRateService.getCurrency.mockReturnValue(CurrencyCode.EUR);
    fetchMock.mockImplementation((url: string) =>
      url.includes('/last-week/') ? jsonResponse(WEEK_USD) : Promise.reject(new Error('offline')),
    );
    exchangeRateService.usdToFiat.mockReturnValue(0.9);
    await priceService.refreshPriceData(PriceTimeframe.WEEK);
    expect(weekYs()).toEqual([90, 99, 108]);
    expect(exchangeRateService.usdToFiat).toHaveBeenCalledWith(1);
  });

  it('treats a missing conversion rate as a failed refresh and caches nothing', async () => {
    exchangeRateService.getCurrency.mockReturnValue(CurrencyCode.EUR);
    fetchMock.mockImplementation((url: string) =>
      url.includes('/last-week/') ? jsonResponse(WEEK_USD) : Promise.reject(new Error('offline')),
    );
    exchangeRateService.usdToFiat.mockImplementation(() => {
      throw new Error('No exchange rate available');
    });
    await expect(priceService.refreshPriceData(PriceTimeframe.WEEK)).rejects.toThrow(
      'No USD conversion rate available',
    );
    expect(priceService.getPriceHistory(PriceTimeframe.WEEK)).toBeNull();
  });

  it('leaves a USD user’s series untouched and does not fetch DAY for WEEK', async () => {
    exchangeRateService.getCurrency.mockReturnValue(CurrencyCode.USD);
    await priceService.refreshPriceData(PriceTimeframe.WEEK);
    expect(weekYs()).toEqual([100, 110, 120]);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      expect.stringContaining('/last-week/'),
    ]);
  });
});

describe('PriceService cache after a currency switch', () => {
  it('reads a price fetched in the previous currency as a stale miss', async () => {
    exchangeRateService.getCurrency.mockReturnValue(CurrencyCode.EUR);
    await priceService.refreshPriceData(PriceTimeframe.DAY);
    expect(priceService.getCurrentPrice(PriceTimeframe.DAY)?.price).toBe(96);

    exchangeRateService.getCurrency.mockReturnValue(CurrencyCode.USD);
    expect(priceService.getCurrentPrice(PriceTimeframe.DAY)).toBeNull();
    expect(priceService.getPriceHistory(PriceTimeframe.DAY)).toBeNull();
    expect(priceService.isPriceStale(PriceTimeframe.DAY)).toBe(true);
  });
});
