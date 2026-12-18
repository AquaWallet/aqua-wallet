import { SwapType, isPegOrder } from './types';
// Not via the `./sideswap` barrel: it re-exports the WebSocket client, dragging connectivity/native
// deps into this pure module.
import { PEG_FEE_CONFIG } from './sideswap/SideSwapConfig';
import type { PegTransaction, ServerStatusResult } from './sideswap/SideSwapTypes';
import { TransactionPriority } from '../fee/types';
import type { FeeRates } from '../fee/types';

/**
 * UI / quote fallback when `SwapLimits.maxAmount` is null (no provider max).
 * ~1000 BTC in sats — same sentinel Instant Swaps and peg quotes already used.
 */
export const NO_MAX_AMOUNT_FALLBACK = 100_000_000_000;

export interface SwapLimits {
  /** Minimum send amount, in the swap's underlying smallest unit (satoshis for BTC/L-BTC/Lightning swaps; USDt's smallest unit for cross-chain swaps) */
  minAmount: number;
  /** Maximum send amount, same unit as minAmount (null = no max) */
  maxAmount: number | null;
  /** Minimum amount including service fee */
  minAmountWithFee: number;
}

export const isPositiveFinite = (value: number | null | undefined): value is number =>
  value != null && Number.isFinite(value) && value > 0;

export const isNonNegativeFinite = (value: number | null | undefined): value is number =>
  value != null && Number.isFinite(value) && value >= 0;

/** A percentage that can be fed to `1 - pct/100` without producing a bogus divisor. */
export const isServiceFeePercent = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(value) && value >= 0 && value < 100;

/** The same bound for a rate: `PegInFeeRate`/`PegOutFeeRate` are 0.001 where a percent is 0.1. */
const isServiceFeeRate = (value: number | null | undefined): value is number =>
  value != null && Number.isFinite(value) && value >= 0 && value < 1;

/**
 * The provider's cut as a percent. `PegInFeeRate`/`PegOutFeeRate` (new peg API) win over the older
 * `server_fee_percent_*`. Units: the former are rates, the latter percents.
 */
export function pegServiceFeePercent(
  serverStatus: ServerStatusResult | null,
  isPegIn: boolean,
): number {
  const rate = isPegIn ? serverStatus?.peg_in_fee_rate : serverStatus?.peg_out_fee_rate;
  if (isServiceFeeRate(rate)) {
    return rate * 100;
  }
  const percent = isPegIn
    ? serverStatus?.server_fee_percent_peg_in
    : serverStatus?.server_fee_percent_peg_out;
  return isServiceFeePercent(percent) ? percent : PEG_FEE_CONFIG.DEFAULT_SERVICE_FEE_PERCENT;
}

/**
 * Changelly quotes carry no fee percent, only the share of the deposit paid out before the network
 * fee: a fixed quote's `result`, a floating quote's `amountTo / amountFrom`. Valid for a same-asset
 * pair only (USDt to USDt); 0, shown as unknown, when the value is not a share.
 */
export function feePercentFromPaidOutShare(paidOutShare: number): number {
  const rate = 1 - paidOutShare;
  return isServiceFeeRate(rate) ? rate * 100 : 0;
}

/**
 * Gross amount the user must send for `minAmount` to survive the service fee. Shared by the
 * hardcoded defaults and the server-driven path so the two can't state different bounds.
 */
function minAmountWithServiceFee(minAmount: number, feePercent: number): number {
  return Math.ceil(minAmount / (1 - feePercent / 100));
}

// Mirrors what `server_status` currently publishes, for the window before it arrives.
const PEG_IN_DEFAULT_MIN_AMOUNT = 10000; // 0.0001 BTC
const PEG_OUT_DEFAULT_MIN_AMOUNT = 25000; // 0.00025 L-BTC

/**
 * Default limits when server status is not available
 */
const DEFAULT_LIMITS: Record<SwapType, SwapLimits> = {
  [SwapType.PEG_IN]: {
    minAmount: PEG_IN_DEFAULT_MIN_AMOUNT,
    maxAmount: null,
    minAmountWithFee: minAmountWithServiceFee(
      PEG_IN_DEFAULT_MIN_AMOUNT,
      PEG_FEE_CONFIG.DEFAULT_SERVICE_FEE_PERCENT,
    ),
  },
  [SwapType.PEG_OUT]: {
    minAmount: PEG_OUT_DEFAULT_MIN_AMOUNT,
    maxAmount: null,
    minAmountWithFee: minAmountWithServiceFee(
      PEG_OUT_DEFAULT_MIN_AMOUNT,
      PEG_FEE_CONFIG.DEFAULT_SERVICE_FEE_PERCENT,
    ),
  },
  [SwapType.ATOMIC_SWAP]: {
    minAmount: 0, // Limits come from price stream error_msg
    maxAmount: null,
    minAmountWithFee: 0,
  },
  [SwapType.LIGHTNING_SWAP]: {
    minAmount: 1000,
    maxAmount: 1000000000, // 10 BTC
    minAmountWithFee: 1000,
  },
  [SwapType.CROSS_CHAIN_SWAP]: {
    minAmount: 1000000000, // 10 USDt (precision 8)
    maxAmount: 100000000000, // 1000 USDt
    minAmountWithFee: 1000000000,
  },
};

export function calculateSwapLimits(
  swapType: SwapType,
  serverStatus: ServerStatusResult | null,
): SwapLimits {
  const defaults = DEFAULT_LIMITS[swapType];

  // Only pegs have server-provided limits; all others use defaults
  if (!serverStatus || !isPegOrder(swapType)) {
    return defaults;
  }

  const isPegIn = swapType === SwapType.PEG_IN;
  const serverMinAmount = isPegIn
    ? serverStatus.min_peg_in_amount
    : serverStatus.min_peg_out_amount;
  // Fall back per field: `validateAmount` reads a NaN minimum as "no minimum", so a malformed
  // `server_status` would silently disable the check instead of degrading to the default.
  const minAmount = isPositiveFinite(serverMinAmount) ? serverMinAmount : defaults.minAmount;
  const feePercent = pegServiceFeePercent(serverStatus, isPegIn);

  return {
    minAmount,
    maxAmount: null,
    minAmountWithFee: minAmountWithServiceFee(minAmount, feePercent),
  };
}

/**
 * The BTC fee rate every peg estimate uses. PRIORITY, because that is the tier the peg deposit
 * transaction is actually broadcast at — a cheaper tier would describe a transaction we never build.
 */
export function getPegBitcoinFeeRate(rates: FeeRates | null | undefined): number {
  const rate = rates?.[TransactionPriority.PRIORITY];
  return isPositiveFinite(rate) ? rate : PEG_FEE_CONFIG.FALLBACK_BTC_FEE_RATE;
}

/**
 * vBytes SideSwap bills for the peg-out payout transaction: `PegOutFixedFeeVsize` (new API), then
 * the older `server_status` field, then a constant.
 */
function pegOutTxVsize(serverStatus: ServerStatusResult | null): number {
  const published = serverStatus?.peg_out_fixed_fee_vsize ?? serverStatus?.peg_out_bitcoin_tx_vsize;
  return isPositiveFinite(published) ? published : PEG_FEE_CONFIG.FALLBACK_PEG_OUT_TX_VSIZE;
}

function pegInFixedFee(serverStatus: ServerStatusResult | null): number {
  const published = serverStatus?.peg_in_fixed_fee;
  return isPositiveFinite(published) ? published : PEG_FEE_CONFIG.PEG_IN_FIXED_FEE;
}

/**
 * Rate SideSwap will build its peg-out payout transaction at, most authoritative first:
 * `peg_status.fee_rate`, then the dearest entry of their published schedule (a cheaper guess would
 * over-promise), then our own mempool estimate — which describes our transactions, not theirs.
 */
function pegOutSettlementRate(
  serverStatus: ServerStatusResult | null,
  fallbackRate?: number,
  serverChosenRate?: number | null,
): number {
  if (isPositiveFinite(serverChosenRate)) {
    return serverChosenRate;
  }
  const published = serverStatus?.bitcoin_fee_rates
    ?.map(entry => entry.value)
    .filter(isPositiveFinite);

  if (published?.length) {
    return Math.max(...published);
  }
  return isPositiveFinite(fallbackRate) ? fallbackRate : PEG_FEE_CONFIG.FALLBACK_BTC_FEE_RATE;
}

/**
 * Peg fee breakdown and resulting receive amount for a given send amount.
 *
 * Implements SideSwap's own formulas verbatim, as their API documents them:
 *   peg-in   payout = round((deposited − fixedFee) × (1 − feeRate))
 *   peg-out  payout = round(deposited × (1 − feeRate)) − ceil(vsize × rate)
 *
 * Single source of truth for peg fee math — shared by SideSwapProvider.getPegQuote (the
 * authoritative quote) and SwapTab's live as-you-type estimate, so the two cannot drift.
 */
export interface PegFeeBreakdown {
  /** The provider's cut. On peg-in this is their entire fee — see `calculatePegFees`. */
  serviceFee: number;
  /** What the provider withholds for its own payout transaction. Always 0 on peg-in. */
  networkFee: number;
  /** Sat/vB behind `networkFee`; peg-out only. */
  settlementFeeRate?: number;
  receiveAmount: number;
}

export function calculatePegFees(
  sendAmount: number,
  isPegIn: boolean,
  serverStatus: ServerStatusResult | null,
  btcFeeRate?: number,
  /** `peg_status.fee_rate` — peg-out only, and authoritative when present. */
  serverPayoutRate?: number | null,
): PegFeeBreakdown {
  const feePercent = pegServiceFeePercent(serverStatus, isPegIn);

  // `Math.max(0, NaN)` is NaN, so a malformed amount would reach the review screen unclamped.
  const amount = isPositiveFinite(sendAmount) ? sendAmount : 0;

  if (isPegIn) {
    // Their flat fee comes off before the percentage, and both parts are theirs — so it all lands
    // in `serviceFee` and a peg-in shows no payout-transaction row.
    const fixedFee = Math.min(amount, pegInFixedFee(serverStatus));
    const receiveAmount = Math.max(0, Math.round((amount - fixedFee) * (1 - feePercent / 100)));
    return {
      serviceFee: amount - receiveAmount,
      networkFee: 0,
      receiveAmount,
    };
  }

  const settlementFeeRate = pegOutSettlementRate(serverStatus, btcFeeRate, serverPayoutRate);
  const afterServiceFee = amount - pegOutServiceCut(amount, feePercent);
  // Rounded UP, though SideSwap describes it as `round(141 × rate)`: at rate 1.015 they withheld
  // 144 where rounding to nearest gives 143. `round(142 × rate)` also fits; ceil is safe for both.
  const networkFee = Math.min(
    afterServiceFee,
    Math.ceil(pegOutTxVsize(serverStatus) * settlementFeeRate),
  );

  return {
    serviceFee: amount - afterServiceFee,
    networkFee,
    settlementFeeRate,
    receiveAmount: afterServiceFee - networkFee,
  };
}

/**
 * SideSwap's percentage cut on a peg-out, as sats. Expressed as the residue of their own rounding
 * (`round(deposited x (1 - pct/100))`) rather than `round(deposited x pct/100)`, because the payout
 * is what they round — the two differ by a sat at some amounts.
 */
export function pegOutServiceCut(amount: number, feePercent: number): number {
  return amount - Math.round(amount * (1 - feePercent / 100));
}

/**
 * The settle amount a peg order should carry, given the latest `peg_status`.
 *
 * Takes SideSwap's `payout` on peg-in, where it is final. Never on peg-out: there it is net of
 * the service fee only (measured: 30000 deposited → payout 29970 → 29547 arrived). The deposit
 * is a last resort for a direct peg-in, which never had a quote.
 *
 * @returns the value to persist, or `undefined` when the stored one already says it
 */
export function resolvePegSettleAmount(
  isPegIn: boolean,
  transaction: Pick<PegTransaction, 'amount' | 'payout'> | null | undefined,
  storedSettleAmount: string | undefined,
): string | undefined {
  const payout = transaction?.payout;
  const deposit = transaction?.amount;

  let next: number | undefined;
  if (isPegIn && isPositiveFinite(payout)) {
    next = payout;
  } else if (!storedSettleAmount && isPositiveFinite(deposit)) {
    next = deposit;
  }

  if (next === undefined) return undefined;
  return String(next) === storedSettleAmount ? undefined : String(next);
}

export function resolvePegDepositAmount(
  transaction: Pick<PegTransaction, 'amount'> | null | undefined,
  storedDepositAmount: string,
): string | undefined {
  if (isPositiveFinite(Number(storedDepositAmount))) return undefined;
  const deposit = transaction?.amount;
  return isPositiveFinite(deposit) ? String(deposit) : undefined;
}
