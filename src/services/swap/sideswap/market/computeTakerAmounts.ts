/**
 * Taker deliver/receive amounts from a market quote.
 *
 * Table from https://sideswap.io/docs/#swaps-api — total fee is always paid by the taker.
 *
 * The docs table is keyed by trade direction **relative to the base asset**. Our request
 * uses `trade_dir` relative to `asset_type` (the asset the user entered). Selling the
 * quote asset is economically buying the base, so we flip Sell↔Buy when `asset_type` is
 * Quote before applying the table.
 */

import type { MarketAssetType, MarketFeeAsset, MarketTradeDir } from './MarketTypes';

export interface QuoteAmountFields {
  /** Amount in the market's base asset (e.g. L-BTC on L-BTC/USDt) */
  base_amount: number;
  /** Amount in the market's quote asset (e.g. USDt on L-BTC/USDt) */
  quote_amount: number;
  server_fee: number;
  fixed_fee: number;
}

export interface TakerAmounts {
  /** Amount the taker delivers to the market */
  deliverAmount: number;
  /** Amount the taker receives from the market */
  receiveAmount: number;
  totalFee: number;
}

/**
 * Map request trade_dir (relative to asset_type) onto the docs table's base-relative dir.
 */
export function toBaseRelativeTradeDir(
  tradeDir: MarketTradeDir,
  assetType: MarketAssetType,
): MarketTradeDir {
  if (assetType === 'Base') {
    return tradeDir;
  }
  return tradeDir === 'Sell' ? 'Buy' : 'Sell';
}

/**
 * Compute how much the taker delivers and receives for a quote status payload.
 */
export function computeTakerAmounts(
  tradeDir: MarketTradeDir,
  feeAsset: MarketFeeAsset,
  amounts: QuoteAmountFields,
  assetType: MarketAssetType,
): TakerAmounts {
  const totalFee = amounts.server_fee + amounts.fixed_fee;
  const { base_amount: baseAmount, quote_amount: quoteAmount } = amounts;
  const baseTradeDir = toBaseRelativeTradeDir(tradeDir, assetType);

  if (baseTradeDir === 'Sell' && feeAsset === 'Base') {
    return {
      deliverAmount: baseAmount + totalFee,
      receiveAmount: quoteAmount,
      totalFee,
    };
  }
  if (baseTradeDir === 'Sell' && feeAsset === 'Quote') {
    return {
      deliverAmount: baseAmount,
      receiveAmount: quoteAmount - totalFee,
      totalFee,
    };
  }
  if (baseTradeDir === 'Buy' && feeAsset === 'Base') {
    return {
      deliverAmount: quoteAmount,
      receiveAmount: baseAmount - totalFee,
      totalFee,
    };
  }
  // Buy + Quote
  return {
    deliverAmount: quoteAmount + totalFee,
    receiveAmount: baseAmount,
    totalFee,
  };
}
