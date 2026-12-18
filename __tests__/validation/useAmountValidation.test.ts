import { renderHook } from '@testing-library/react-native';
import { useAmountValidation } from '../../src/services/validation/useAmountValidation';
import type { UseAmountValidationArgs } from '../../src/services/validation/useAmountValidation';
import { useReceiveAmountValidation } from '../../src/services/validation/useReceiveAmountValidation';
import type { UseReceiveAmountValidationArgs } from '../../src/services/validation/useReceiveAmountValidation';
import { DisplayUnit } from '../../src/services/utils/units';
import { CurrencyCode } from '../../src/services/utils/types';
import { THIN_SPACE } from '../../src/services/utils/format/constants';
import { lbtcAsset } from '../utils/mocks.helper';

jest.mock('react-i18next', () => ({
  ...jest.requireActual('react-i18next'),
  useTranslation: () => ({
    t: (key: string, options?: { amount?: string; balance?: string }) => {
      const value = options?.amount ?? options?.balance;
      return value === undefined ? key : `${key}:${value}`;
    },
  }),
}));

// The real useUtils reads the app, exchange-rate and wallet-settings hooks; the formatters it
// binds are the real ones, bound here to USD.
jest.mock('../../src/services/utils/useUtils', () => {
  const format = jest.requireActual('../../src/services/utils/format/format');
  const { CurrencyCode: Currency } = jest.requireActual('../../src/services/utils/types');
  return {
    useUtils: () => ({
      format: {
        amount: format.formatAmount,
        crypto: (amount: number, asset: unknown, unit: unknown, options: unknown) =>
          format.formatCrypto(amount, asset, unit, Currency.USD, options),
      },
    }),
  };
});

const target = {
  kind: 'crypto',
  asset: lbtcAsset,
  displayUnit: DisplayUnit.BTC,
  currency: CurrencyCode.USD,
} as const;

// $100,000 per BTC: 1 sat = $0.001
const fiatBounds = { currency: CurrencyCode.USD, satoshiToFiat: (amount: number) => amount / 1000 };

const validate = async (args: Partial<UseAmountValidationArgs>) =>
  (await renderHook(() => useAmountValidation({ amount: 1, target, ...args }))).result.current;

describe('useAmountValidation', () => {
  it('treats a zero amount as not ready rather than as an error', async () => {
    expect(await validate({ amount: 0, min: 25_026 })).toMatchObject({
      isValid: false,
      error: null,
      balanceOverride: undefined,
    });
  });

  it('shows a crypto bound with its ticker', async () => {
    const { balanceOverride } = await validate({ min: 25_026 });
    expect(balanceOverride).toBe(`sendMinLabel:0.00${THIN_SPACE}025${THIN_SPACE}026 L-BTC`);
  });

  it('keeps every digit group of a BTC-unit bound that ends in zeros', async () => {
    const { balanceOverride } = await validate({ min: 100 });
    expect(balanceOverride).toBe(`sendMinLabel:0.00${THIN_SPACE}000${THIN_SPACE}100 L-BTC`);
  });

  it('shows the minimum in fiat, rounded up, when fiatBounds is set', async () => {
    const { error, balanceOverride } = await validate({ min: 25_026, fiatBounds });
    expect(error).toBe('sendBelowMinimumAmount');
    expect(balanceOverride).toBe('sendMinLabel:$25.03');
  });

  it('shows the maximum in fiat, rounded down', async () => {
    const { balanceOverride } = await validate({ amount: 30_000, max: 25_029, fiatBounds });
    expect(balanceOverride).toBe('sendMaxLabel:$25.02');
  });

  it('shows the spendable balance as the balance line, in the display unit even in fiat entry', async () => {
    const { error, balanceOverride } = await validate({
      amount: 30_000,
      balance: 25_029,
      fiatBounds,
    });
    expect(error).toBe('insufficientFundsTitle');
    expect(balanceOverride).toBe(`amountInputBalance:0.00${THIN_SPACE}025${THIN_SPACE}029`);
  });

  it('formatBound applies the same rules to a bound judged elsewhere', async () => {
    const { formatBound } = await validate({ fiatBounds });
    expect(formatBound(25_026, 'min')).toBe('$25.03');
    expect(formatBound(25_029, 'max')).toBe('$25.02');
  });
});

describe('useReceiveAmountValidation', () => {
  const message = async (args: Partial<UseReceiveAmountValidationArgs>) =>
    (
      await renderHook(() =>
        useReceiveAmountValidation({
          amount: 1_000,
          asset: lbtcAsset,
          displayUnit: DisplayUnit.Sats,
          minAmount: 1_000,
          maxAmount: 25_000_000,
          hasLimits: true,
          ...args,
        }),
      )
    ).result.current;

  it.each<[string, Partial<UseReceiveAmountValidationArgs>, string | null]>([
    ['below the minimum', { amount: 999 }, 'receiveAmountMinimumIs:1,000 L-Sats'],
    ['above the maximum', { amount: 25_000_001 }, 'receiveAmountMaximumIs:25,000,000 L-Sats'],
    ['on a bound', { amount: 1_000 }, null],
    ['still empty', { amount: 0 }, null],
    ['below the minimum when the provider has no limits', { amount: 999, hasLimits: false }, null],
  ])('reports an amount %s as %p', async (_case, args, expected) => {
    expect(await message(args)).toBe(expected);
  });
});
