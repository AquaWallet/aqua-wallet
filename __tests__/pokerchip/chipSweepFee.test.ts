import {
  chosenFeeState,
  sweepFeeQuote,
  type ChipSweepFeeState,
} from '../../src/services/pokerchip/chipSweepFee';
import type { FeeQuoteState } from '../../src/services/fee/hooks/useFeeQuote';
import { applyFeeChoice, type FeeChoice } from '../../src/services/fee/sendFee';
import { TransactionPriority } from '../../src/services/fee/types';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { chip, rates } from './chip.helper';

describe('sweepFeeQuote', () => {
  it('prices Standard and Priority from the sweep size', () => {
    const quote = sweepFeeQuote(chip(10_000), rates);
    expect(quote.vsize).toBe(110);
    expect(quote.options.map(o => o.feeAmount)).toEqual([220, 550]);
    expect(quote.defaultChoice).toEqual({ kind: 'tier', priority: TransactionPriority.STANDARD });
    expect(quote.sweepTotal).toBe(10_000);
    expect(quote.networkFeeAssetId).toBe(AssetId.BTC);
    expect(quote.error).toBeNull();
  });
  it('drops a tier that would leave less than dust', () => {
    const quote = sweepFeeQuote(chip(1_000), rates);
    expect(quote.options.map(o => o.feeAmount)).toEqual([220]);
  });
  it('offers no tier when every tier leaves dust', () => {
    const quote = sweepFeeQuote(chip(700), rates);
    expect(quote.options).toEqual([]);
    expect(quote.defaultChoice).toBeNull();
    expect(quote.error).toEqual({
      kind: 'insufficientFee',
      feeAssetId: AssetId.BTC,
      balance: 700,
      required: 220,
    });
    expect(quote.vsize).toBe(110);
    expect(quote.minCustomFeeRate).toBe(rates.minimum);
    expect(applyFeeChoice(quote, { kind: 'custom', feeRate: 1 })).toMatchObject({
      feeAmount: 110,
      isEnabled: true,
    });
  });
  it('lets a custom rate go below Standard', () => {
    const quote = sweepFeeQuote(chip(10_000), rates);
    expect(quote.minCustomFeeRate).toBe(rates.minimum);
    expect(applyFeeChoice(quote, { kind: 'custom', feeRate: 1 })?.feeAmount).toBe(110);
  });
});

describe('chosenFeeState', () => {
  const standardSelected = (status: FeeQuoteState['status'], canSend: boolean): FeeQuoteState => {
    const quote = sweepFeeQuote(chip(10_000), rates);
    const feeChoice: FeeChoice = { kind: 'tier', priority: TransactionPriority.STANDARD };
    return {
      status,
      quote,
      error: null,
      feeChoice,
      selectedFee: applyFeeChoice(quote, feeChoice),
      canSend,
      selectFeeChoice: jest.fn(),
      retry: jest.fn(),
    };
  };

  it.each<[string, FeeQuoteState, Partial<ChipSweepFeeState>]>([
    [
      'signs at the selected fee, the chip paying it',
      standardSelected('ready', true),
      { status: 'ready', feeAmount: 220, received: 9_780 },
    ],
    [
      'offers no fee to sign while the quote is still out',
      standardSelected('estimating', false),
      { status: 'estimating', feeAmount: undefined, received: undefined },
    ],
  ])('%s', (_behaviour, quote, expected) => {
    expect(chosenFeeState(chip(10_000), quote)).toEqual({
      ...expected,
      feeAsset: Asset.fromId(AssetId.BTC),
      problem: undefined,
      retry: quote.retry,
      choice: { quote, vsize: 110 },
    });
  });
});
