/**
 * Changelly API contracts are proxied through Ankara, not called directly.
 */

import { AssetId, Asset } from '../../wallet/types';
import { SwapOrderStatus } from '../types';
import { utilsService } from '../../utils/UtilsService';
import { DisplayUnit } from '../../utils/units';
import { SwapProviderError, SwapProviderErrorCode } from '../errors';

// ============================================
// API REQUEST/RESPONSE TYPES
// ============================================

/**
 * POST /get-fix-rate-for-amount — request body
 *
 * Request a fixed-rate quote with locked price.
 * At least one of amountFrom/amountTo must be provided.
 */
export interface ChangellyFixedRateRequest {
  from: string;
  to: string;
  amountFrom?: string;
  amountTo?: string;
}

/**
 * POST /get-fix-rate-for-amount — response
 *
 * Fixed-rate quote with rateId for order creation.
 * `id` is the rateId used in createFixedOrder.
 * `result` is the exchange rate.
 * `expiredAt` is a Unix timestamp (seconds) for rate validity.
 */
export interface ChangellyFixedQuoteResponse {
  id: string;
  result: string;
  from: string;
  to: string;
  networkFee: string;
  max: string;
  maxFrom: string;
  maxTo: string;
  min: string;
  minFrom: string;
  minTo: string;
  amountFrom: string;
  amountTo: string;
  expiredAt: number;
}

/**
 * POST /quote — request body (variable-rate)
 */
export interface ChangellyQuoteRequest {
  from: string;
  to: string;
  amountFrom: string;
}

/**
 * POST /quote — response (variable-rate)
 *
 * Returns rate and amounts for variable-rate orders.
 */
export interface ChangellyQuoteResponse {
  from: string;
  to: string;
  networkFee: string;
  amountFrom: string;
  amountTo: string;
  max: string;
  maxFrom: string;
  maxTo: string;
  min: string;
  minFrom: string;
  minTo: string;
  visibleAmount: string;
  rate: string;
  fee: string;
}

// ============================================
// ORDER TYPES
// ============================================

/**
 * POST /create-fix-transaction — request body
 *
 * Creates a fixed-rate order. Requires rateId from a fixed quote.
 * At least one of amountFrom/amountTo must be provided.
 */
export interface ChangellyFixedOrderRequest {
  from: string;
  to: string;
  address: string;
  rateId: string;
  refundAddress: string;
  amountFrom?: string;
  amountTo?: string;
}

/**
 * POST /create-fix-transaction — response
 */
export interface ChangellyFixedOrderResponse {
  id: string;
  trackUrl: string;
  createdAt: number;
  type: 'fixed';
  status: ChangellyOrderStatusValue;
  currencyFrom: string;
  currencyTo: string;
  payinAddress: string;
  amountExpectedFrom: string;
  payoutAddress: string;
  refundAddress?: string;
  amountExpectedTo: string;
  networkFee: string;
  payTill: string;
}

/**
 * POST /create-transaction — request body (variable-rate)
 */
export interface ChangellyVariableOrderRequest {
  from: string;
  to: string;
  address: string;
  refundAddress?: string;
  amountFrom?: string;
}

/**
 * POST /create-transaction — response
 */
export interface ChangellyVariableOrderResponse {
  id: string;
  trackUrl: string;
  createdAt: number;
  type: 'float';
  status: ChangellyOrderStatusValue;
  currencyFrom: string;
  currencyTo: string;
  payinAddress: string;
  amountExpectedFrom: string;
  payoutAddress: string;
  refundAddress?: string;
  amountExpectedTo: string;
  networkFee: string;
}

// ============================================
// ORDER STATUS
// ============================================

/**
 * Changelly order status values.
 *
 * Flow: new → waiting → confirming → exchanging → sending → finished
 *       ↘ hold → (may resolve or fail)
 *       ↘ failed/refunded/expired/overdue
 */
export type ChangellyOrderStatusValue =
  | 'new'
  | 'waiting'
  | 'confirming'
  | 'exchanging'
  | 'sending'
  | 'finished'
  | 'failed'
  | 'refunded'
  | 'hold'
  | 'overdue'
  | 'expired';

// ============================================
// ASSET MAPPING
// ============================================

/**
 * Map our AssetId to Changelly's currency identifier.
 *
 * Changelly uses simple string IDs (not coin+network like SideShift).
 *
 * Note: USDT_TON excluded — requires memo support we don't have.
 */
const ASSET_TO_CHANGELLY: ReadonlyMap<AssetId, string> = new Map([
  [AssetId.BTC, 'btc'],
  [AssetId.LBTC, 'lbtc'],
  [AssetId.USDT_LIQUID, 'lusdt'],
  [AssetId.USDT_ETH, 'usdt20'],
  [AssetId.USDT_TRX, 'usdtrx'],
  [AssetId.USDT_BEP, 'usdtbsc'],
  [AssetId.USDT_SOL, 'usdtsol'],
  [AssetId.USDT_POL, 'usdtpolygon'],
  // USDT_TON excluded: deposits require a memo which we don't support yet
]);

/**
 * Convert our AssetId to Changelly's currency identifier.
 * Throws if the asset is not supported by Changelly.
 */
export function toChangellyAssetId(assetId: AssetId): string {
  const mapped = ASSET_TO_CHANGELLY.get(assetId);
  if (!mapped) {
    throw new SwapProviderError({
      code: SwapProviderErrorCode.PAIR_NOT_SUPPORTED,
      message: `Asset ${assetId} is not supported by Changelly`,
    });
  }
  return mapped;
}

// ============================================
// STATUS MAPPING
// ============================================

/**
 * Map Changelly order status to our SwapOrderStatus.
 *
 */
export function mapChangellyStatus(status: ChangellyOrderStatusValue): SwapOrderStatus {
  switch (status) {
    case 'new':
    case 'waiting':
      return SwapOrderStatus.WAITING;
    case 'confirming':
    case 'exchanging':
    case 'hold':
      return SwapOrderStatus.PROCESSING;
    case 'sending':
      return SwapOrderStatus.SENDING;
    case 'finished':
      return SwapOrderStatus.COMPLETED;
    case 'failed':
      return SwapOrderStatus.FAILED;
    case 'refunded':
      return SwapOrderStatus.REFUNDED;
    // Changelly reports an unpaid float order as overdue, and an unpaid fixed order as expired.
    case 'expired':
    case 'overdue':
      return SwapOrderStatus.EXPIRED;
    default:
      // Unknown status — keep polling
      return SwapOrderStatus.PROCESSING;
  }
}

export function isChangellyFinalStatus(status: ChangellyOrderStatusValue): boolean {
  return (
    status === 'finished' ||
    status === 'refunded' ||
    status === 'expired' ||
    status === 'overdue' ||
    status === 'failed'
  );
}

// ============================================
// DECIMAL CONVERSION HELPERS
// ============================================

/**
 * Convert smallest unit (sats) to decimal string for Changelly API.
 *
 * Uses utilsService.units.convertFromSmallestUnit() — NEVER manual division.
 * Output is formatted with `.toFixed(precision)` for API serialization consistency.
 *
 * DisplayUnit.BTC is only used for BTC-like assets (BTC, L-BTC).
 * For non-BTC assets like USDt, it's ignored — asset.precision is used instead.
 */
export function toChangellyDecimal(sats: number, asset: Asset): string {
  const decimalValue = utilsService.units.convertFromSmallestUnit(sats, asset, DisplayUnit.BTC);
  return decimalValue.toFixed(asset.precision);
}

/**
 * Parse decimal string from Changelly API to smallest unit (sats).
 *
 * Uses utilsService.units.convertToSmallestUnit() — NEVER manual multiplication.
 *
 * DisplayUnit.BTC is only used for BTC-like assets (BTC, L-BTC).
 * For non-BTC assets like USDt, it's ignored — asset.precision is used instead.
 */
export function fromChangellyDecimal(decimalString: string, asset: Asset): number {
  const parsed = parseFloat(decimalString);
  if (isNaN(parsed)) {
    return 0;
  }
  return utilsService.units.convertToSmallestUnit(parsed, asset, DisplayUnit.BTC);
}
