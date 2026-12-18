/**
 * captureFiatRateSnapshot: the one press-time snapshot comes
 * from the live cache (selected currency, else global) — not a mount-stale rate —
 * and a cold rate falls back to global without throwing.
 */

// Control the cache lookups by replacing the service singleton.
jest.mock('../../src/services/gdk/NativeGdk', () => ({}));
jest.mock('../../src/services/price/ExchangeRateService', () => ({
  exchangeRateService: {
    getCachedRateFor: jest.fn(),
    getGlobalRate: jest.fn(),
    satoshiToFiat: jest.fn(),
  },
}));

import {
  captureFiatRateSnapshot,
  fiatRateSnapshotFromRaw,
  formatFiatAtSnapshot,
  formatTransactionFee,
  formatTransactionFiat,
  formatValueAtTime,
  transactionSignMode,
} from '../../src/services/transactions/displayUtils';
import { exchangeRateService } from '../../src/services/price/ExchangeRateService';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { CurrencyCode } from '../../src/services/utils/types';
import { DisplayUnit } from '../../src/services/utils/units';
import { APPROX_GLYPH } from '../../src/services/utils/format';
import { ExchangeRateSource, type ExchangeRateData } from '../../src/services/price/exchangeTypes';
import { TransactionType, type Transaction } from '../../src/services/transactions/types';
import { forceLTRText } from '../../src/theme/rtl';

const svc = exchangeRateService as jest.Mocked<typeof exchangeRateService>;

const rate = (r: number, currency: CurrencyCode): ExchangeRateData => ({
  rate: r,
  currency,
  currencySymbol: '',
  source: ExchangeRateSource.KRAKEN,
  timestamp: 0,
});

beforeEach(() => {
  svc.getCachedRateFor.mockReset();
  svc.getGlobalRate.mockReset();
  svc.satoshiToFiat.mockReset();
});

describe('captureFiatRateSnapshot', () => {
  it('uses the selected-currency cached rate when present', () => {
    svc.getCachedRateFor.mockReturnValue(rate(50000, CurrencyCode.EUR));
    svc.getGlobalRate.mockReturnValue(rate(60000, CurrencyCode.USD));

    expect(captureFiatRateSnapshot(CurrencyCode.EUR)).toEqual({
      rate: 50000,
      currency: CurrencyCode.EUR,
    });
    expect(svc.getCachedRateFor).toHaveBeenCalledWith(CurrencyCode.EUR);
  });

  it('falls back to the global rate when the selected currency is not cached', () => {
    svc.getCachedRateFor.mockReturnValue(null);
    svc.getGlobalRate.mockReturnValue(rate(60000, CurrencyCode.USD));

    expect(captureFiatRateSnapshot(CurrencyCode.EUR)).toEqual({
      rate: 60000,
      currency: CurrencyCode.USD,
    });
  });

  it('uses the global rate directly when no currency is selected', () => {
    svc.getGlobalRate.mockReturnValue(rate(60000, CurrencyCode.USD));

    expect(captureFiatRateSnapshot()).toEqual({ rate: 60000, currency: CurrencyCode.USD });
    expect(svc.getCachedRateFor).not.toHaveBeenCalled();
  });

  it('yields no snapshot (no throw) when nothing is cached', () => {
    svc.getCachedRateFor.mockReturnValue(null);
    svc.getGlobalRate.mockReturnValue(null);

    expect(captureFiatRateSnapshot(CurrencyCode.EUR)).toBeUndefined();
  });
});

describe('formatValueAtTime values the full debit, like the header', () => {
  const lbtc = Asset.fromId(AssetId.LBTC);
  const snapshot = { rate: 50000, currency: CurrencyCode.EUR };
  // 640 sats to the recipient + 320-sat fee = 960 sats @ €50k/BTC = €0.48.
  const recipient = 640;
  const fee = 320;

  const tx = (over: Partial<Transaction>): Transaction => ({
    id: 'tx1',
    type: TransactionType.SEND,
    timestamp: 0,
    amount: -(recipient + fee),
    amountFormatted: '0',
    amountCompactFormatted: '0',
    isPending: false,
    asset: lbtc,
    ...over,
  });

  it('uses the snapshot rate + currency on the fee-inclusive amount, not recipientGetsAmount', () => {
    const value = formatValueAtTime(
      tx({ fiatRateSnapshot: snapshot, recipientGetsAmount: recipient }),
    );
    // Snapshot currency + rate, not the (unstubbed) global one.
    expect(value).toBe(forceLTRText('€0,48'));
  });

  it('is undefined (never invented) without a snapshot', () => {
    expect(formatValueAtTime(tx({}))).toBeUndefined();
  });
});

describe('formatTransactionFiat / formatFiatAtSnapshot share one fiat gate', () => {
  const lbtc = Asset.fromId(AssetId.LBTC);
  const usdt = Asset.fromId(AssetId.USDT_LIQUID);
  const both = (amount: number, asset: Asset, r: number, currency: CurrencyCode) => [
    formatTransactionFiat(amount, asset, rate(r, currency)),
    formatFiatAtSnapshot(amount, asset, { rate: r, currency }),
  ];

  it('both format a positive BTC-like amount identically, from the passed rate', () => {
    // 100_000 sats = 0.001 BTC @ €50,000 = €50.
    const [tx, exec] = both(100_000, lbtc, 50_000, CurrencyCode.EUR);
    expect(tx).toBe(forceLTRText('€50,00'));
    expect(exec).toBe(tx);
  });

  it.each([0, -1, NaN, Infinity])('both reject a non-positive/non-finite rate: %p', r => {
    const [tx, exec] = both(100_000, lbtc, r, CurrencyCode.EUR);
    expect(tx).toBeUndefined();
    expect(exec).toBeUndefined();
  });

  it('both reject a non-BTC-like asset', () => {
    const [tx, exec] = both(100_000, usdt, 50_000, CurrencyCode.EUR);
    expect(tx).toBeUndefined();
    expect(exec).toBeUndefined();
  });

  it('both reject an amount that converts to zero fiat', () => {
    const [tx, exec] = both(0, lbtc, 50_000, CurrencyCode.EUR);
    expect(tx).toBeUndefined();
    expect(exec).toBeUndefined();
  });
});

describe('formatTransactionFee', () => {
  const lbtc = Asset.fromId(AssetId.LBTC);
  const btc = Asset.fromId(AssetId.BTC);
  const usdt = Asset.fromId(AssetId.USDT_LIQUID);

  it('in-asset (taxi): formats against the tx asset and never produces fiat, even with a rate', () => {
    // 0.07 USDt in smallest units.
    const res = formatTransactionFee(7_000_000, usdt, true, DisplayUnit.BTC, CurrencyCode.USD, {
      kind: 'live',
      rate: rate(60_000, CurrencyCode.USD),
    });

    expect(res.feeFormatted).toContain('USDT');
    expect(res.feeFormatted).not.toContain('L-BTC');
    expect(res.feeAmountFiat).toBeUndefined();
    expect(svc.satoshiToFiat).not.toHaveBeenCalled();
  });

  it('native fee on Liquid: formats against L-BTC and converts fiat via satoshiToFiat', () => {
    svc.satoshiToFiat.mockReturnValue(0.16);

    const res = formatTransactionFee(320, usdt, false, DisplayUnit.Sats, CurrencyCode.USD, {
      kind: 'live',
      rate: rate(50_000, CurrencyCode.USD),
    });

    expect(res.feeFormatted).toContain('L-');
    expect(svc.satoshiToFiat).toHaveBeenCalledWith(320);
    expect(res.feeAmountFiat).toBe(forceLTRText('$0.16'));
  });

  it('native fee on Bitcoin: formats against BTC', () => {
    svc.satoshiToFiat.mockReturnValue(0.16);

    const res = formatTransactionFee(320, btc, false, DisplayUnit.BTC, CurrencyCode.USD, {
      kind: 'live',
      rate: rate(50_000, CurrencyCode.USD),
    });

    expect(res.feeFormatted).toContain('BTC');
    expect(res.feeFormatted).not.toContain('L-');
  });

  it('no rate: fiat stays undefined regardless of fee asset', () => {
    const native = formatTransactionFee(320, lbtc, false, DisplayUnit.Sats, CurrencyCode.USD, {
      kind: 'live',
      rate: null,
    });
    const inAsset = formatTransactionFee(7_000_000, usdt, true, DisplayUnit.BTC, CurrencyCode.USD, {
      kind: 'live',
      rate: null,
    });

    expect(native.feeAmountFiat).toBeUndefined();
    expect(inAsset.feeAmountFiat).toBeUndefined();
  });
});

describe('formatTransactionFee with a snapshot source', () => {
  const lbtc = Asset.fromId(AssetId.LBTC);
  const usdt = Asset.fromId(AssetId.USDT_LIQUID);
  const snapshot = { rate: 50_000, currency: CurrencyCode.USD };

  it('converts at the snapshot rate with the approx marker and never touches the global rate', () => {
    // 320 sats @ $50,000/BTC = $0.16.
    const res = formatTransactionFee(320, lbtc, false, DisplayUnit.Sats, CurrencyCode.USD, {
      kind: 'snapshot',
      snapshot,
      approx: true,
    });

    expect(res.feeAmountFiat).toBe(forceLTRText(`${APPROX_GLYPH} $0.16`));
    expect(svc.satoshiToFiat).not.toHaveBeenCalled();
  });

  it('is undefined without a snapshot', () => {
    const res = formatTransactionFee(320, lbtc, false, DisplayUnit.Sats, CurrencyCode.USD, {
      kind: 'snapshot',
      snapshot: undefined,
      approx: true,
    });

    expect(res.feeAmountFiat).toBeUndefined();
  });

  it('is undefined for an in-asset fee even with a snapshot', () => {
    const res = formatTransactionFee(7_000_000, usdt, true, DisplayUnit.BTC, CurrencyCode.USD, {
      kind: 'snapshot',
      snapshot,
      approx: true,
    });

    expect(res.feeAmountFiat).toBeUndefined();
  });

  it('uses the fee asset, not the tx asset', () => {
    const res = formatTransactionFee(320, usdt, false, DisplayUnit.Sats, CurrencyCode.USD, {
      kind: 'snapshot',
      snapshot,
      approx: true,
    });

    expect(res.feeAmountFiat).toBe(forceLTRText(`${APPROX_GLYPH} $0.16`));
  });

  it('drops a zero fiat result', () => {
    const res = formatTransactionFee(0, lbtc, false, DisplayUnit.Sats, CurrencyCode.USD, {
      kind: 'snapshot',
      snapshot,
      approx: true,
    });

    expect(res.feeAmountFiat).toBeUndefined();
  });
});

describe('fiatRateSnapshotFromRaw', () => {
  it('builds a snapshot from persisted raw metadata', () => {
    expect(
      fiatRateSnapshotFromRaw({ fiatRateAtExecution: '50000', currencyAtExecution: 'USD' }),
    ).toEqual({ rate: 50000, currency: CurrencyCode.USD });
  });

  it('returns undefined (no artificial context) when the raw fields are missing or empty', () => {
    expect(fiatRateSnapshotFromRaw({})).toBeUndefined();
    expect(
      fiatRateSnapshotFromRaw({ fiatRateAtExecution: '', currencyAtExecution: '' }),
    ).toBeUndefined();
  });

  it('returns undefined for an unknown currency or an unusable rate', () => {
    expect(
      fiatRateSnapshotFromRaw({ fiatRateAtExecution: '50000', currencyAtExecution: 'XYZ' }),
    ).toBeUndefined();
    expect(
      fiatRateSnapshotFromRaw({ fiatRateAtExecution: '0', currencyAtExecution: 'USD' }),
    ).toBeUndefined();
    expect(
      fiatRateSnapshotFromRaw({ fiatRateAtExecution: 'abc', currencyAtExecution: 'USD' }),
    ).toBeUndefined();
  });

  it('feeds Value at Time when passed to formatFiatAtSnapshot', () => {
    const snapshot = fiatRateSnapshotFromRaw({
      fiatRateAtExecution: '50000',
      currencyAtExecution: CurrencyCode.EUR,
    });
    // 100_000 sats = 0.001 BTC @ €50,000 = €50.
    expect(formatFiatAtSnapshot(100_000, Asset.fromId(AssetId.LBTC), snapshot!)).toBe(
      forceLTRText('€50,00'),
    );
  });
});

describe('transactionSignMode', () => {
  it('returns auto for SEND/SWAP/PEG', () => {
    expect(transactionSignMode(TransactionType.SEND)).toBe('auto');
    expect(transactionSignMode(TransactionType.SWAP)).toBe('auto');
    expect(transactionSignMode(TransactionType.PEG)).toBe('auto');
  });

  it('returns never for RECEIVE/FEE/REDEPOSIT', () => {
    expect(transactionSignMode(TransactionType.RECEIVE)).toBe('never');
    expect(transactionSignMode(TransactionType.FEE)).toBe('never');
    expect(transactionSignMode(TransactionType.REDEPOSIT)).toBe('never');
  });

  it('returns never for any other type by default', () => {
    expect(transactionSignMode(TransactionType.INSUFFICIENT_FUNDS)).toBe('never');
  });
});
