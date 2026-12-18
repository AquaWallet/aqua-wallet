import type { Asset } from '../wallet/types';
import { SwapType, getSwapType, getSwapAssetLiquidId, isPegOrder } from './types';
import { calculatePegFees } from './swapLimits';
import type { PriceStreamResult, ServerStatusResult } from './sideswap/SideSwapTypes';

/** True when a price-stream message belongs to this pair and direction. */
export function priceStreamMatchesPair(
  price: PriceStreamResult,
  deliverAsset: Asset,
  receiveAsset: Asset,
): boolean {
  return (
    price.asset === getSwapAssetLiquidId(deliverAsset, receiveAsset) &&
    price.send_bitcoins === deliverAsset.isLBTC()
  );
}

export interface ComputeSwapReceiveAmountParams {
  deliverAsset: Asset;
  receiveAsset: Asset;
  /** Smallest units. */
  deliverAmount: number;
  sideswapPrice: PriceStreamResult | null;
  serverStatus: ServerStatusResult | null;
  /** Resolved by the caller via getPegBitcoinFeeRate(bitcoinRates). */
  pegBtcFeeRate: number;
}

/**
 * Live receive-side estimate for the swap form: pegs are priced locally, atomic swaps from the
 * SideSwap price stream (only when the stream matches the current pair and direction).
 */
export function computeSwapReceiveAmount({
  deliverAsset,
  receiveAsset,
  deliverAmount,
  sideswapPrice,
  serverStatus,
  pegBtcFeeRate,
}: ComputeSwapReceiveAmountParams): number {
  if (deliverAmount <= 0) {
    return 0;
  }

  const swapType = getSwapType(deliverAsset, receiveAsset);

  if (isPegOrder(swapType)) {
    // Same formula and same rate tier as SideSwapProvider.getPegQuote (the authoritative
    // quote) — keeps this live estimate from drifting from the review screen's number.
    return calculatePegFees(
      deliverAmount,
      swapType === SwapType.PEG_IN,
      serverStatus,
      pegBtcFeeRate,
    ).receiveAmount;
  }

  if (
    swapType === SwapType.ATOMIC_SWAP &&
    sideswapPrice?.send_amount &&
    sideswapPrice?.recv_amount &&
    priceStreamMatchesPair(sideswapPrice, deliverAsset, receiveAsset)
  ) {
    return Math.floor(deliverAmount * (sideswapPrice.recv_amount / sideswapPrice.send_amount));
  }

  return 0;
}
