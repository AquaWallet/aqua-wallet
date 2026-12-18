/**
 * Map Aqua send/receive assets onto a SideSwap market + trade params.
 */

import type { Asset } from '../../../wallet/types';
import { SwapProviderError, SwapProviderErrorCode } from '../../errors';
import type {
  MarketAssetType,
  MarketFeeAsset,
  MarketInfo,
  MarketTradeDir,
  MarketAssetPair,
  MarketType,
} from './MarketTypes';

export interface ResolvedMarket {
  market: MarketInfo;
  assetPair: MarketAssetPair;
  assetType: MarketAssetType;
  tradeDir: MarketTradeDir;
  feeAsset: MarketFeeAsset;
}

const MARKET_TYPE_PRIORITY: Record<MarketType, number> = {
  Stablecoin: 0,
  Amp: 1,
  Token: 2,
};

function pairMatchesMarket(sendLower: string, receiveLower: string, market: MarketInfo): boolean {
  const base = market.asset_pair.base.toLowerCase();
  const quote = market.asset_pair.quote.toLowerCase();
  return (
    (base === sendLower && quote === receiveLower) || (base === receiveLower && quote === sendLower)
  );
}

/**
 * Find a market covering send→receive and set asset_type/trade_dir.
 *
 * Aqua always sells the send asset for the receive asset → `trade_dir: "Sell"`.
 * `asset_type` is whichever side of the pair the send asset is on.
 */
export function resolveMarket(
  markets: MarketInfo[],
  sendAsset: Asset,
  receiveAsset: Asset,
): ResolvedMarket {
  const sendId = sendAsset.toLiquidId();
  const receiveId = receiveAsset.toLiquidId();
  if (!sendId || !receiveId) {
    throw new SwapProviderError({
      code: SwapProviderErrorCode.VALIDATION_ERROR,
      message: `Missing Liquid asset id for market resolve: ${sendAsset.ticker} → ${receiveAsset.ticker}`,
    });
  }

  const sendLower = sendId.toLowerCase();
  const receiveLower = receiveId.toLowerCase();

  const matching = markets
    .filter(m => pairMatchesMarket(sendLower, receiveLower, m))
    .sort((a, b) => MARKET_TYPE_PRIORITY[a.type] - MARKET_TYPE_PRIORITY[b.type]);

  const market = matching[0];

  if (!market) {
    throw new SwapProviderError({
      code: SwapProviderErrorCode.PAIR_NOT_SUPPORTED,
      message: `No market for ${sendAsset.ticker} ↔ ${receiveAsset.ticker}`,
    });
  }

  const base = market.asset_pair.base.toLowerCase();
  const assetType: MarketAssetType = base === sendLower ? 'Base' : 'Quote';
  const tradeDir: MarketTradeDir = 'Sell';

  return {
    market,
    assetPair: market.asset_pair,
    assetType,
    tradeDir,
    feeAsset: market.fee_asset,
  };
}
