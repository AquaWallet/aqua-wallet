/**
 * Swap fee breakdown — the single source for every fee figure the review UI shows. Rows and
 * total are two projections of one array, so a fee cannot leave one without leaving the other.
 */

import { SwapType, ServiceFeeType, isPegOrder, isBtcLusdtShiftPair } from './types';
import { pegOutServiceCut, isPositiveFinite } from './swapLimits';
import { Asset, AssetId } from '../wallet/types';
import type { SwapOrder as DbSwapOrder } from '../database/models/SwapOrder';
import { isSwapOrderFailed } from './swapOrderUtils';

const BTC_ASSET = Asset.fromId(AssetId.BTC);
const LBTC_ASSET = Asset.fromId(AssetId.LBTC);

export type SwapFeeKind = 'service' | 'depositNetwork' | 'settlementNetwork';

export interface SwapFeeComponent {
  kind: SwapFeeKind;
  /** Smallest unit of `asset`, never negative. */
  amount: number;
  /** Denomination of `amount`. The row's chain label comes from here, not the swap direction. */
  asset: Asset;
  /** true → added to what leaves the wallet; false → deducted from what arrives. */
  paidOnTop: boolean;
  /** Sat/vB that genuinely produced `amount`. Absent when no rate backs it. */
  rate?: number;
}

export interface SwapFeeDualAmount {
  primaryAmount: number;
  primaryAsset: Asset;
  secondaryAmount: number;
  secondaryAsset: Asset;
}

export interface SwapFeePairPresentation {
  total: SwapFeeDualAmount;
  service?: SwapFeeDualAmount;
  network?: SwapFeeDualAmount;
  /** Fraction (0.002 → 0.2%). Absent when there is no service fee. */
  serviceFeeRate?: number;
}

export interface SwapFeeBreakdown {
  type: SwapType;
  /** In display order. */
  components: readonly SwapFeeComponent[];
  total: number;
  totalAsset: Asset;
  /** What leaves the wallet, in the send asset: `sendAmount` plus every fee paid on top. */
  outflow: number;
  /** What the provider receives — the amount the user entered. */
  sendAmount: number;
  /** `outflow − sendAmount`. */
  paidOnTop: number;
  /** A deposit fee was expected but never measured — render the total as approximate. */
  incomplete: boolean;
  /** Provider's percentage cut as a fraction (0.001 → 0.1%). Persisted pegs only. */
  serviceFeeRate?: number;
  includedFeePercent?: number;
  receiveAsset?: Asset;
  pairPresentation?: SwapFeePairPresentation;
  /** Atomic only: amounts without the fee; their ratio is the pair price. */
  preFeeAmounts?: PreFeeAmounts;
}

export interface PreFeeAmounts {
  sendAmount: number;
  receiveAmount: number;
}

/**
 * The fee-bearing part of a swap. `SwapQuote` satisfies it structurally; an executed order
 * reconstructs one from its persisted columns, so both share this arithmetic.
 */
export interface SwapFeeSource {
  type: SwapType;
  sendAsset: Asset;
  receiveAsset?: Asset;
  /** What the provider receives. */
  sendAmount: number;
  receiveAmount?: number;
  serviceFee: number;
  networkFee: number;
  serviceFeeAsset?: Asset;
  networkFeeAsset?: Asset;
  /** Sat/vB behind `networkFee`; peg-out only, and absent when reconstructed after the fact. */
  settlementFeeRate?: number;
  /** `feeRate` is absent when reconstructed after the fact — the rate is not persisted. */
  depositTxFee?: { amount: number; feeRate?: number };
  serviceFeeRate?: number;
  includedFeePercent?: number;
}

/** Send includes the fee when it is paid in the send asset; receive is net of it otherwise. */
function preFeeAmounts(params: {
  sendAsset: Asset;
  receiveAsset: Asset;
  sendAmount: number;
  receiveAmount: number;
  feeAsset: Asset;
  totalFee: number;
}): PreFeeAmounts | null {
  const { sendAsset, receiveAsset, feeAsset, totalFee } = params;
  let { sendAmount, receiveAmount } = params;
  if (sendAmount <= 0 || receiveAmount <= 0) {
    return null;
  }
  if (feeAsset.id === sendAsset.id) {
    sendAmount -= totalFee;
  } else if (feeAsset.id === receiveAsset.id) {
    receiveAmount += totalFee;
  } else {
    return null;
  }
  if (sendAmount <= 0 || receiveAmount <= 0) {
    return null;
  }
  return { sendAmount, receiveAmount };
}

function dualAmount(
  feeAssetAmount: number,
  feeAsset: Asset,
  otherAsset: Asset,
  rate: number,
): SwapFeeDualAmount {
  return {
    primaryAmount: feeAssetAmount,
    primaryAsset: feeAsset,
    secondaryAmount: Math.round(feeAssetAmount * rate),
    secondaryAsset: otherAsset,
  };
}

function buildPairPresentation(
  quote: SwapFeeSource,
  feeAsset: Asset,
  serviceFee: number,
  networkFee: number,
  preFee: PreFeeAmounts,
): SwapFeePairPresentation | undefined {
  const receiveAsset = quote.receiveAsset;
  const totalFee = serviceFee + networkFee;
  if (!receiveAsset || totalFee <= 0) {
    return undefined;
  }

  // Units of the non-fee pair asset per 1 unit of `feeAsset`.
  const rate =
    feeAsset.id === quote.sendAsset.id
      ? preFee.receiveAmount / preFee.sendAmount
      : preFee.sendAmount / preFee.receiveAmount;
  if (!Number.isFinite(rate) || rate <= 0) {
    return undefined;
  }

  const primaryAsset = feeAsset;
  const secondaryAsset = feeAsset.id === quote.sendAsset.id ? receiveAsset : quote.sendAsset;

  const presentation: SwapFeePairPresentation = {
    total: dualAmount(totalFee, primaryAsset, secondaryAsset, rate),
  };

  if (serviceFee > 0) {
    presentation.service = dualAmount(serviceFee, primaryAsset, secondaryAsset, rate);
    const serviceInSend =
      feeAsset.id === quote.sendAsset.id ? serviceFee : Math.round(serviceFee * rate);
    if (quote.sendAmount > 0 && serviceInSend > 0) {
      presentation.serviceFeeRate = serviceInSend / quote.sendAmount;
    }
  }

  if (networkFee > 0) {
    presentation.network = dualAmount(networkFee, primaryAsset, secondaryAsset, rate);
  }

  return presentation;
}

/** Derived from the frozen quote alone — no live rates, no server status. */
export function buildSwapFeeBreakdown(quote: SwapFeeSource): SwapFeeBreakdown {
  const components: SwapFeeComponent[] = [];

  // Market atomics: both legs share fee_asset. Prefer explicit assets; never default service to
  // sendAsset when network is L-BTC — that mixed USDt dust with L-sats in the total.
  const atomicFeeAsset =
    quote.type === SwapType.ATOMIC_SWAP
      ? quote.networkFeeAsset ?? quote.serviceFeeAsset ?? LBTC_ASSET
      : undefined;

  const pushService = () => {
    if (quote.serviceFee > 0) {
      components.push({
        kind: 'service',
        amount: quote.serviceFee,
        asset: atomicFeeAsset ?? quote.serviceFeeAsset ?? quote.sendAsset,
        paidOnTop: false,
      });
    }
  };

  /** The transaction we broadcast. Absent until a dry run measures it. */
  const pushDeposit = (asset: Asset) => {
    if (quote.depositTxFee) {
      components.push({
        kind: 'depositNetwork',
        amount: quote.depositTxFee.amount,
        asset,
        paidOnTop: true,
        rate: quote.depositTxFee.feeRate,
      });
    }
  };

  const pushSettlement = (asset: Asset, rate?: number) => {
    if (quote.networkFee > 0) {
      components.push({
        kind: 'settlementNetwork',
        amount: quote.networkFee,
        asset,
        paidOnTop: false,
        rate,
      });
    }
  };

  // Only pegs and BTC <-> L-USDt broadcast a deposit transaction of ours; a 0 service fee simply
  // renders no row.
  pushService();
  const isSideShiftDeposit =
    !!quote.receiveAsset && isBtcLusdtShiftPair(quote.sendAsset, quote.receiveAsset);
  const expectsDeposit = isPegOrder(quote.type) || isSideShiftDeposit;

  switch (quote.type) {
    case SwapType.PEG_IN:
      // SideSwap withholds ONE fee, already carried by the service row — `networkFee` is 0 here.
      pushDeposit(BTC_ASSET);
      pushSettlement(LBTC_ASSET);
      break;

    case SwapType.PEG_OUT:
      pushDeposit(LBTC_ASSET);
      pushSettlement(BTC_ASSET, quote.settlementFeeRate);
      break;

    case SwapType.ATOMIC_SWAP:
      // Instant: serviceFee is 0 (margin in price); Market: server_fee may be set with serviceFeeAsset.
      pushSettlement(atomicFeeAsset ?? LBTC_ASSET);
      break;

    case SwapType.LIGHTNING_SWAP:
      // Our lockup tx is quoted separately by the send flow, not here.
      pushSettlement(quote.networkFeeAsset ?? LBTC_ASSET);
      break;

    case SwapType.CROSS_CHAIN_SWAP:
      // `networkFee` is in the RECEIVE asset here, so it is not addable — service fee only.
      if (isSideShiftDeposit) {
        pushDeposit(quote.sendAsset.isBTC() ? BTC_ASSET : LBTC_ASSET);
      }
      break;

    default: {
      const _exhaustive: never = quote.type;
      return _exhaustive;
    }
  }

  // Mixed denominations: pegs (BTC + L-BTC) and market atomics that omit fee assets while
  // sending a non-L-BTC asset (should set serviceFeeAsset / networkFeeAsset instead).
  const assets = new Set(components.map(component => component.asset.id));
  const totalAsset = assets.size === 1 ? components[0].asset : quote.sendAsset;

  const paidOnTop = components
    .filter(component => component.paidOnTop && component.asset.id === quote.sendAsset.id)
    .reduce((sum, component) => sum + component.amount, 0);

  // Peg BTC↔L-BTC are 1:1 sats so a mixed-asset sum is still meaningful. Atomic legs are
  // forced onto one fee asset above — never sum USDt units with L-sats.
  const total = components.reduce((sum, component) => sum + component.amount, 0);

  const preFee =
    atomicFeeAsset && quote.receiveAsset && quote.receiveAmount != null
      ? preFeeAmounts({
          sendAsset: quote.sendAsset,
          receiveAsset: quote.receiveAsset,
          sendAmount: quote.sendAmount,
          receiveAmount: quote.receiveAmount,
          feeAsset: atomicFeeAsset,
          totalFee: total,
        })
      : null;
  const pairPresentation =
    preFee && atomicFeeAsset
      ? buildPairPresentation(
          quote,
          atomicFeeAsset,
          ofAmount(components, 'service'),
          ofAmount(components, 'settlementNetwork'),
          preFee,
        )
      : undefined;

  return {
    type: quote.type,
    components,
    total,
    totalAsset,
    outflow: quote.sendAmount + paidOnTop,
    sendAmount: quote.sendAmount,
    paidOnTop,
    incomplete: expectsDeposit && !quote.depositTxFee,
    pairPresentation,
    preFeeAmounts: preFee ?? undefined,
    serviceFeeRate: quote.serviceFeeRate,
    includedFeePercent: quote.includedFeePercent,
    receiveAsset: quote.receiveAsset,
  };
}

function ofAmount(components: readonly SwapFeeComponent[], kind: SwapFeeKind): number {
  return components.find(component => component.kind === kind)?.amount ?? 0;
}

export type CrossChainSendFeeKind = 'provider' | 'destinationNetwork' | 'sendNetwork';

export interface CrossChainSendFeeRow {
  kind: CrossChainSendFeeKind;
  amount: number;
}

export interface CrossChainSendFees {
  rows: CrossChainSendFeeRow[];
  total: number;
}

export function buildCrossChainSendFees({
  serviceFee,
  networkFee,
  sendNetworkFee,
  displayStep,
}: {
  serviceFee: number;
  networkFee: number;
  sendNetworkFee: number;
  displayStep: number;
}): CrossChainSendFees {
  const destinationNetworkFee =
    isPositiveFinite(networkFee) && networkFee <= serviceFee ? networkFee : 0;
  const candidates: CrossChainSendFeeRow[] = [
    { kind: 'provider', amount: serviceFee - destinationNetworkFee },
    { kind: 'destinationNetwork', amount: destinationNetworkFee },
    { kind: 'sendNetwork', amount: sendNetworkFee },
  ];
  const exact = candidates.filter(row => row.amount > 0);
  const exactTotal = exact.reduce((sum, row) => sum + row.amount, 0);

  const steps = exact.map(row => Math.floor(row.amount / displayStep));
  let spareSteps = Math.round(exactTotal / displayStep) - steps.reduce((sum, n) => sum + n, 0);
  const byRemainder = exact
    .map((row, index) => ({ index, remainder: row.amount % displayStep }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const { index } of byRemainder) {
    if (spareSteps <= 0) break;
    steps[index] += 1;
    spareSteps -= 1;
  }

  const rows = exact.map((row, index) => ({ ...row, amount: steps[index] * displayStep }));
  return { rows, total: rows.reduce((sum, row) => sum + row.amount, 0) };
}

const toAmount = (value: string | undefined): number => {
  const parsed = Number(value);
  return isPositiveFinite(parsed) ? parsed : 0;
};

/** An alt-USDt send's provider side, read back from its saved order; null for any other order. */
export function crossChainSendFeesFromOrder(
  order: DbSwapOrder,
): { serviceFee: number; networkFee: number; feePercent: number } | null {
  if (
    order.swapType !== SwapType.CROSS_CHAIN_SWAP ||
    order.fromAsset !== AssetId.USDT_LIQUID ||
    isSwapOrderFailed(order)
  ) {
    return null;
  }
  // deposit − settle is only a fee when both sides are the same dollar, not the BTC pair.
  if (Asset.fromId(order.toAsset as AssetId).isBTC()) {
    return null;
  }
  const depositAmount = toAmount(order.depositAmount);
  const settleAmount = toAmount(order.settleAmount);
  if (depositAmount <= 0 || settleAmount <= 0) {
    return null;
  }
  return {
    serviceFee: Math.max(0, depositAmount - settleAmount),
    networkFee: toAmount(order.settleNetworkFee),
    feePercent:
      order.serviceFeeType === ServiceFeeType.PERCENTAGE ? Number(order.serviceFeeValue) || 0 : 0,
  };
}

/** Fee asset for a persisted atomic: L-BTC when it is in the pair (SideSwap Base), else send. */
function atomicFeeAssetFromOrder(from: Asset, to: Asset): Asset {
  if (from.isLBTC() || to.isLBTC()) {
    return LBTC_ASSET;
  }
  return from;
}

export function swapFeeBreakdownFromOrder(order: DbSwapOrder): SwapFeeBreakdown | null {
  const sendAmount = toAmount(order.depositAmount);
  const settleAmount = toAmount(order.settleAmount);

  if (sendAmount <= 0) {
    return null;
  }

  // An atomic swap's fee sits inside the quoted receive amount — unlike a peg's it cannot be
  // derived from the two amounts, so it is stored explicitly. Instant Swaps leave serviceFee
  // at 0 (margin in price); Market API persists server_fee as FLAT serviceFeeValue.
  if (order.swapType === SwapType.ATOMIC_SWAP) {
    const networkFee = toAmount(order.settleNetworkFee);
    const serviceFee =
      order.serviceFeeType === ServiceFeeType.FLAT ? toAmount(order.serviceFeeValue) : 0;
    if (networkFee <= 0 && serviceFee <= 0) {
      return null;
    }
    const sendAsset = Asset.fromId(order.fromAsset as AssetId);
    const receiveAsset = Asset.fromId(order.toAsset as AssetId);
    const feeAsset = atomicFeeAssetFromOrder(sendAsset, receiveAsset);
    return buildSwapFeeBreakdown({
      type: SwapType.ATOMIC_SWAP,
      sendAsset,
      receiveAsset,
      sendAmount,
      receiveAmount: settleAmount > 0 ? settleAmount : undefined,
      serviceFee,
      networkFee,
      serviceFeeAsset: feeAsset,
      networkFeeAsset: feeAsset,
    });
  }

  if (!order.isPegOrder || settleAmount <= 0) {
    return null;
  }

  const withheld = Math.max(0, sendAmount - settleAmount);

  // Peg-in withholds a single fee; splitting it invents data — the old split produced a "Liquid
  // fee" that swung between 90 and 0 across two identically charged pegs. Peg-out has two real
  // parts: the published percentage cut, remainder as their tx fee, capped at what was withheld.
  const feePercent = Number(order.serviceFeeValue);
  const hasFeePercent =
    order.serviceFeeType === ServiceFeeType.PERCENTAGE &&
    Number.isFinite(feePercent) &&
    feePercent > 0;
  const percentCut = hasFeePercent ? pegOutServiceCut(sendAmount, feePercent) : 0;
  const serviceFee = order.isPegIn ? withheld : Math.min(withheld, percentCut);
  const networkFee = withheld - serviceFee;

  return buildSwapFeeBreakdown({
    type: order.isPegIn ? SwapType.PEG_IN : SwapType.PEG_OUT,
    sendAsset: Asset.fromId(order.fromAsset as AssetId),
    receiveAsset: Asset.fromId(order.toAsset as AssetId),
    sendAmount,
    receiveAmount: settleAmount,
    serviceFee,
    networkFee,
    depositTxFee: order.depositNetworkFee
      ? { amount: toAmount(order.depositNetworkFee) }
      : undefined,
    serviceFeeRate: hasFeePercent ? feePercent / 100 : undefined,
  });
}
