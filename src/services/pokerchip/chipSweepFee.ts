import type { FeeQuoteState } from '../fee/hooks/useFeeQuote';
import { defaultTierChoice, feeForRate, resolveSendFeeQuote } from '../fee/sendFee';
import type { SendFeeQuote } from '../fee/sendFee';
import { TransactionPriority } from '../fee/types';
import type { FeeRates } from '../fee/types';
import { Asset, AssetId } from '../wallet/types';
import type { ChipBalance } from './ChipService';
import { sweepLeavesSpendable, sweepVsize } from './chipSweep';
import { sweepFeeAsset, sweepReceived } from './chipSweepFeePolicy';

export type ChipSweepFeeProblem =
  | { kind: 'syncing' }
  | { kind: 'insufficientFee' }
  | { kind: 'estimateFailed'; cause: unknown };

export interface ChipSweepFeeChoice {
  quote: FeeQuoteState;
  vsize: number;
}

export interface ChipSweepFeeState {
  status: 'estimating' | 'ready';
  feeAmount: number | undefined;
  feeAsset: Asset;
  received: number | undefined;
  problem: ChipSweepFeeProblem | undefined;
  retry: () => void;
  choice: ChipSweepFeeChoice | undefined;
}

/**
 * Prices a sweep with the send review's fee model. The chip is not in the wallet, so there is no
 * GDK dry run: the resolver gets an estimate built from the sweep's known size. Unlike a send, a
 * tier that would leave the destination less than dust is not offered.
 */
export function sweepFeeQuote(chip: ChipBalance, rates: FeeRates): SendFeeQuote {
  const vsize = sweepVsize(chip.utxos.length);
  const baseFee = feeForRate(1, vsize);
  const quote = resolveSendFeeQuote({
    asset: Asset.fromId(AssetId.BTC),
    sendAll: true,
    amount: chip.amount,
    gdkEstimate: { fee: baseFee, vsize, sendAmount: chip.amount - baseFee },
    gdkError: null,
    rates,
    taxiFee: null,
    networkFeeAssetBalance: chip.amount,
    assetBalance: chip.amount,
  });
  const options = quote.options.filter(option =>
    sweepLeavesSpendable(chip.amount, option.feeAmount),
  );
  return {
    ...quote,
    options,
    defaultChoice: defaultTierChoice(options),
    error:
      options.length > 0
        ? null
        : {
            kind: 'insufficientFee',
            feeAssetId: AssetId.BTC,
            balance: chip.amount,
            required: feeForRate(rates[TransactionPriority.ECONOMY], vsize),
          },
  };
}

export function sweepFeeState(
  chip: ChipBalance,
  parts: Omit<ChipSweepFeeState, 'feeAsset' | 'received'>,
): ChipSweepFeeState {
  return {
    ...parts,
    feeAsset: sweepFeeAsset(chip),
    received: parts.feeAmount !== undefined ? sweepReceived(chip, parts.feeAmount) : undefined,
  };
}

export function chosenFeeState(chip: ChipBalance, quote: FeeQuoteState): ChipSweepFeeState {
  // Cached rates can price the quote while the fetch is still in flight and the fee section shows
  // only a placeholder; signing then would commit a fee the user never saw.
  const feeAmount = quote.canSend ? quote.selectedFee?.feeAmount : undefined;
  return sweepFeeState(chip, {
    status: quote.status === 'ready' ? 'ready' : 'estimating',
    feeAmount,
    problem: undefined,
    retry: quote.retry,
    choice: { quote, vsize: sweepVsize(chip.utxos.length) },
  });
}
