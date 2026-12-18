jest.mock('../../src/services/gdk/NativeGdk', () => ({}));
jest.mock('../../src/services/useApp', () => ({
  useApp: () => ({ currentWallet: null }),
}));
jest.mock('../../src/services/settings/hooks/useWalletSettings', () => ({
  useWalletSettings: () => ({ displayUnit: 'BTC' }),
}));

// A mutable rate table the hook reads through the real useExchangeRate: `global` is what a
// no-arg subscriber sees, `cached` is what a per-currency subscriber seeds from. The fetch
// never resolves so "still loading" stays deterministic.
const rates: { global: unknown; cached: unknown } = { global: null, cached: null };
jest.mock('../../src/services/price/ExchangeRateService', () => ({
  exchangeRateService: {
    getGlobalRate: () => rates.global,
    getCachedRateFor: () => rates.cached,
    getRateForCurrency: () => new Promise(() => {}),
    subscribe: () => () => {},
    satoshiToFiat: jest.fn(() => 65),
    fiatToSatoshi: jest.fn(() => 100_000),
    getCurrency: () => 'USD',
    getSource: () => 'BITSTAMP',
  },
}));

import { act, renderHook } from '@testing-library/react-native';

import { useAmountInput } from '../../src/services/utils/hooks/useAmountInput';
import { exchangeRateService } from '../../src/services/price/ExchangeRateService';
import { ExchangeRateSource } from '../../src/services/price/exchangeTypes';
import { CurrencyCode } from '../../src/services/utils/types';
import { InputMode } from '../../src/services/utils/format';
import { forceLTRText } from '../../src/theme/rtl';
import { lbtcAsset, lightningAsset } from './mocks.helper';
import { ONE_BTC_IN_SATS } from './constants.helper';

const USD_RATE = {
  rate: 65_000,
  currency: CurrencyCode.USD,
  currencySymbol: '$',
  source: ExchangeRateSource.BITSTAMP,
  timestamp: 0,
};

const typeDigit = async (result: { current: ReturnType<typeof useAmountInput> }, digit: string) =>
  await act(() => result.current.handleNumpadKey({ type: 'number', value: digit }));

beforeEach(() => {
  rates.global = null;
  rates.cached = null;
  jest.clearAllMocks();
});

describe('useAmountInput conversionAmount', () => {
  it('hides the line when there is no exchange rate at all', async () => {
    const { result } = await renderHook(() => useAmountInput({ asset: lbtcAsset }));
    expect(result.current.conversionAmount).toBeUndefined();
  });

  it('shows a zero placeholder in the opposite denomination before anything is typed', async () => {
    rates.global = USD_RATE;
    const { result } = await renderHook(() => useAmountInput({ asset: lbtcAsset }));
    expect(result.current.conversionAmount).toBe(forceLTRText('$0.00'));
  });

  it('formats the crypto side with the display asset, not the funding asset', async () => {
    // A Lightning send funds from L-BTC but must read "BTC" - the only place the two differ.
    rates.global = USD_RATE;
    const { result } = await renderHook(() =>
      useAmountInput({ asset: lbtcAsset, displayAsset: lightningAsset }),
    );
    await act(() => result.current.handleToggleInputMode());

    expect(result.current.inputMode).toBe(InputMode.Fiat);
    expect(result.current.conversionAmount).toContain('BTC');
    expect(result.current.conversionAmount).not.toContain('L-BTC');
  });

  it('converts a crypto entry through the cached per-currency rate', async () => {
    rates.global = USD_RATE;
    const { result } = await renderHook(() => useAmountInput({ asset: lbtcAsset }));
    await typeDigit(result, '5');

    expect(result.current.conversionAmount).toBe(forceLTRText('$65.00'));
    expect(exchangeRateService.satoshiToFiat).toHaveBeenCalledWith(
      5 * ONE_BTC_IN_SATS,
      CurrencyCode.USD,
      undefined,
    );
  });

  it('reports loading while the selected currency has no cached rate yet', async () => {
    rates.global = USD_RATE;
    const { result } = await renderHook(() =>
      useAmountInput({ asset: lbtcAsset, currencyCode: CurrencyCode.EUR }),
    );
    await typeDigit(result, '5');

    expect(result.current.conversionAmount).toBeNull();
  });
});
