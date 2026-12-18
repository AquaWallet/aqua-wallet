import { act, renderHook } from '@testing-library/react-native';
import { useAmountInput } from '../../src/services/utils/hooks/useAmountInput';
import type { Asset } from '../../src/services/wallet/types';
import { InputMode } from '../../src/services/utils/format';
import { DisplayUnit } from '../../src/services/utils/units';
import { CurrencyCode } from '../../src/services/utils/types';
import { btcAsset, usdtAsset } from './mocks.helper';
import { ONE_USDT } from './constants.helper';

const mockSatoshiToFiat = jest.fn();
const mockFiatToSatoshi = jest.fn();
const mockUnfetchedCurrencies = new Set<string>();

jest.mock('../../src/services/price/hooks/useExchangeRate', () => ({
  useExchangeRate: (currency?: string) => ({
    rate: currency !== undefined && mockUnfetchedCurrencies.has(currency) ? null : 65_000,
    isLoading: false,
    currency: 'USD',
    source: 'aqua',
    satoshiToFiat: mockSatoshiToFiat,
    fiatToSatoshi: mockFiatToSatoshi,
  }),
}));

jest.mock('../../src/services/useApp', () => ({
  useApp: () => ({ currentWallet: null }),
}));

jest.mock('../../src/services/settings/hooks/useWalletSettings', () => ({
  useWalletSettings: () => ({ displayUnit: 'BTC' }),
}));

const renderForAsset = async (asset: Asset) =>
  await renderHook<ReturnType<typeof useAmountInput>, { asset: Asset }>(
    ({ asset: a }) => useAmountInput({ asset: a }),
    { initialProps: { asset } },
  );

describe('useAmountInput fiat mode vs. asset capability', () => {
  it('#847: drops to crypto when the asset has no fiat support, so digits are not read as fiat', async () => {
    const { result, rerender } = await renderForAsset(btcAsset);

    await act(() => result.current.handleToggleInputMode());
    expect(result.current.inputMode).toBe(InputMode.Fiat);

    await rerender({ asset: usdtAsset });
    expect(result.current.inputMode).toBe(InputMode.Crypto);

    await act(() => result.current.handleNumpadKey({ type: 'number', value: '5' }));

    expect(result.current.amount).toBe(5 * ONE_USDT);
  });

  it('#847: resets rather than suspends — returning to an asset with fiat support stays crypto', async () => {
    const { result, rerender } = await renderForAsset(btcAsset);

    await act(() => result.current.handleToggleInputMode());
    await rerender({ asset: usdtAsset });
    expect(result.current.inputMode).toBe(InputMode.Crypto);

    await rerender({ asset: btcAsset });
    expect(result.current.inputMode).toBe(InputMode.Crypto);
  });

  it('#847: refuses to enter fiat mode for an asset without fiat support', async () => {
    const { result } = await renderForAsset(usdtAsset);

    await act(() => result.current.handleToggleInputMode());

    expect(result.current.inputMode).toBe(InputMode.Crypto);
  });

  it('exposes fiatBounds only while typing in fiat', async () => {
    const { result } = await renderForAsset(btcAsset);
    expect(result.current.fiatBounds).toBeUndefined();

    await act(() => result.current.handleToggleInputMode());

    expect(result.current.fiatBounds).toEqual({
      currency: result.current.selectedCurrency,
      satoshiToFiat: mockSatoshiToFiat,
    });
  });

  it('refuses fiat digits until the new currency rate loads, then reads them as fiat', async () => {
    mockFiatToSatoshi.mockReturnValue(7_700);
    const { result, rerender } = await renderForAsset(btcAsset);
    await act(() => result.current.handleToggleInputMode());

    mockUnfetchedCurrencies.add(CurrencyCode.EUR);
    await act(() => result.current.handleUnitChange(DisplayUnit.BTC, CurrencyCode.EUR));
    await act(() => result.current.handleNumpadKey({ type: 'number', value: '5' }));

    expect(result.current.inputMode).toBe(InputMode.Fiat);
    expect(result.current.amount).toBe(0);

    mockUnfetchedCurrencies.delete(CurrencyCode.EUR);
    await rerender({ asset: btcAsset });
    await act(() => result.current.handleNumpadKey({ type: 'number', value: '5' }));

    expect(mockFiatToSatoshi).toHaveBeenCalledWith(5);
    expect(result.current.amount).toBe(7_700);
  });
});
