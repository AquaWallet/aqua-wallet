/**
 * SideSwap market (Swaps) API types.
 *
 * Envelope: JSON-RPC method is always `"market"`; the action is the single key
 * under `params` / `result` (e.g. `{ start_quotes: { … } }`).
 *
 * Docs: https://sideswap.io/docs/#swaps-api
 */

export type MarketAssetType = 'Base' | 'Quote';
export type MarketTradeDir = 'Sell' | 'Buy';
export type MarketFeeAsset = 'Base' | 'Quote';
export type MarketType = 'Stablecoin' | 'Amp' | 'Token';

export interface MarketAssetPair {
  base: string;
  quote: string;
}

export interface MarketInfo {
  asset_pair: MarketAssetPair;
  fee_asset: MarketFeeAsset;
  type: MarketType;
}

export interface ListMarketsResult {
  markets: MarketInfo[];
}

/** UTXO as required by `start_quotes` (Elements confidential). */
export interface MarketUtxo {
  txid: string;
  vout: number;
  asset: string;
  value: number;
  asset_bf: string;
  value_bf: string;
  redeem_script: string | null;
}

export interface StartQuotesParams {
  asset_pair: MarketAssetPair;
  asset_type: MarketAssetType;
  amount: number;
  trade_dir: MarketTradeDir;
  utxos: MarketUtxo[];
  receive_address: string;
  change_address: string;
}

export interface StartQuotesResult {
  fee_asset: MarketFeeAsset;
  quote_sub_id: number;
}

export interface QuoteSuccess {
  quote_id: number;
  base_amount: number;
  quote_amount: number;
  server_fee: number;
  fixed_fee: number;
  /** Milliseconds while the quote can be accepted (~25–40s). */
  ttl: number;
}

export interface QuoteLowBalance {
  available: number;
  base_amount: number;
  quote_amount: number;
  server_fee: number;
  fixed_fee: number;
}

export interface QuoteError {
  error_msg: string;
}

/** Discriminated by a single present key (SideSwap status object). */
export type QuoteStatus =
  | { Success: QuoteSuccess; LowBalance?: never; Error?: never }
  | { LowBalance: QuoteLowBalance; Success?: never; Error?: never }
  | { Error: QuoteError; Success?: never; LowBalance?: never };

export interface MarketQuoteNotification {
  amount: number;
  asset_pair: MarketAssetPair;
  asset_type: MarketAssetType;
  trade_dir: MarketTradeDir;
  quote_sub_id: number;
  status: QuoteStatus;
}

/** Top-level `params` on a `method: "market"` notification. */
export interface MarketNotificationParams {
  quote?: MarketQuoteNotification;
  market_added?: { market: MarketInfo };
  market_removed?: { asset_pair: MarketAssetPair };
}

export interface GetQuoteParams {
  quote_id: number;
}

export interface GetQuoteResult {
  pset: string;
  ttl: number;
  /** Hex secret to unblind the receive output (confirmed on mainnet spike). */
  receive_ephemeral_sk?: string;
  /** Hex secret to unblind the change output (confirmed on mainnet spike). */
  change_ephemeral_sk?: string;
}

export interface TakerSignParams {
  quote_id: number;
  pset: string;
}

export interface TakerSignResult {
  txid: string;
}

export type ParsedQuoteStatus =
  | { kind: 'Success'; data: QuoteSuccess }
  | { kind: 'LowBalance'; data: QuoteLowBalance }
  | { kind: 'Error'; data: QuoteError };

export function parseQuoteStatus(status: QuoteStatus): ParsedQuoteStatus {
  if ('Success' in status && status.Success) {
    return { kind: 'Success', data: status.Success };
  }
  if ('LowBalance' in status && status.LowBalance) {
    return { kind: 'LowBalance', data: status.LowBalance };
  }
  if ('Error' in status && status.Error) {
    return { kind: 'Error', data: status.Error };
  }
  throw new Error('Unknown market quote status');
}
