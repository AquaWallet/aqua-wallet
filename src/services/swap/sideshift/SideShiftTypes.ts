import { AssetId, Asset } from '../../wallet/types';
import { SwapOrderStatus } from '../types';
import { utilsService, DisplayUnit } from '../../utils';
import { SwapProviderError, SwapProviderErrorCode } from '../errors';

// ============================================
// API RESPONSE TYPES
// ============================================

/**
 * GET /permissions
 */
export interface SideShiftPermissionsResponse {
  createdAt?: string;
  createShift: boolean;
}

/**
 * GET /pair/{from}/{to}
 *
 * Rate and limits for a trading pair.
 * All numeric values are decimal strings.
 */
export interface SideShiftPairInfo {
  rate: string;
  min: string;
  max: string;
  depositCoin: string;
  settleCoin: string;
  depositNetwork: string;
  settleNetwork: string;
}

// ============================================
// QUOTE TYPES (Fixed-rate)
// ============================================

/**
 * POST /quotes — request body
 */
export interface SideShiftQuoteRequest {
  depositCoin: string;
  depositNetwork: string;
  settleCoin: string;
  settleNetwork: string;
  depositAmount?: string;
  settleAmount?: string;
  affiliateId: string;
}

/**
 * POST /quotes — response
 */
export interface SideShiftQuoteResponse {
  id: string;
  createdAt: string;
  depositCoin: string;
  depositNetwork: string;
  settleCoin: string;
  settleNetwork: string;
  depositAmount: string;
  settleAmount: string;
  rate: string;
  expiresAt: string;
}

// ============================================
// ORDER TYPES
// ============================================

/**
 * POST /shifts/variable — request body
 */
export interface SideShiftVariableOrderRequest {
  depositCoin: string;
  depositNetwork: string;
  settleCoin: string;
  settleNetwork: string;
  settleAddress: string;
  affiliateId: string;
  refundAddress?: string;
}

/**
 * POST /shifts/variable — response
 */
export interface SideShiftVariableOrderResponse {
  id: string;
  createdAt: string;
  depositCoin: string;
  depositNetwork: string;
  settleCoin: string;
  settleNetwork: string;
  depositAddress: string;
  settleAddress: string;
  depositMin: string;
  depositMax: string;
  type: 'variable';
  expiresAt: string;
  status: SideShiftOrderStatusValue;
  settleCoinNetworkFee?: string;
  depositMemo?: string;
  settleMemo?: string;
}

/**
 * POST /shifts/fixed — request body
 */
export interface SideShiftFixedOrderRequest {
  quoteId: string;
  settleAddress: string;
  affiliateId: string;
  refundAddress?: string;
}

/**
 * POST /shifts/fixed — response
 */
export interface SideShiftFixedOrderResponse {
  id: string;
  createdAt: string;
  depositCoin: string;
  depositNetwork: string;
  settleCoin: string;
  settleNetwork: string;
  depositAddress: string;
  settleAddress: string;
  depositAmount: string;
  settleAmount: string;
  depositMin: string;
  depositMax: string;
  type: 'fixed';
  quoteId: string;
  rate: string;
  expiresAt: string;
  status: SideShiftOrderStatusValue;
  refundAddress?: string;
  depositMemo?: string;
  settleMemo?: string;
}

// ============================================
// ORDER STATUS TYPES
// ============================================

/**
 * GET /shifts/{orderId} — response
 *
 * Full order status used during polling.
 */
export interface SideShiftOrderStatusResponse {
  id: string;
  createdAt: string;
  depositCoin: string;
  depositNetwork: string;
  settleCoin: string;
  settleNetwork: string;
  depositAddress: string;
  settleAddress: string;
  depositMin?: string;
  depositMax?: string;
  type: 'variable' | 'fixed';
  depositAmount?: string;
  settleAmount?: string;
  rate?: string;
  expiresAt?: string;
  status: SideShiftOrderStatusValue;
  updatedAt?: string;
  depositHash?: string;
  settleHash?: string;
  depositReceivedAt?: string;
  settleCoinNetworkFee?: string;
  depositMemo?: string;
  settleMemo?: string;
}

/**
 * SideShift order status values
 *
 * Flow: waiting → pending → processing → review → settling → settled
 *       ↘ refund → refunding → refunded
 *       ↘ expired
 */
export type SideShiftOrderStatusValue =
  | 'waiting'
  | 'pending'
  | 'processing'
  | 'review'
  | 'settling'
  | 'settled'
  | 'refund'
  | 'refunding'
  | 'refunded'
  | 'expired';

export interface SideShiftApiError {
  error: {
    message: string;
  };
}

// ============================================
// SIDESHIFT ASSET MAPPING
// ============================================

export interface SideShiftAssetId {
  /** Full ID in format "coin-network" (e.g., "usdt-ethereum") */
  id: string;
  coin: string;
  network: string;
}

/**
 * Map our AssetId to SideShift's asset identifier.
 *
 * Static lookup table — explicit, not clever.
 */
const ASSET_TO_SIDESHIFT: ReadonlyMap<AssetId, SideShiftAssetId> = new Map([
  [AssetId.USDT_ETH, { id: 'usdt-ethereum', coin: 'USDT', network: 'ethereum' }],
  [AssetId.USDT_TRX, { id: 'usdt-tron', coin: 'USDT', network: 'tron' }],
  [AssetId.USDT_BEP, { id: 'usdt-bsc', coin: 'USDT', network: 'bsc' }],
  [AssetId.USDT_SOL, { id: 'usdt-solana', coin: 'USDT', network: 'solana' }],
  [AssetId.USDT_POL, { id: 'usdt-polygon', coin: 'USDT', network: 'polygon' }],
  // TON disabled: deposits require a memo (shift ID) which we don't support yet.
  // All TON deposits go to the same address — without memo, funds are unattributable.
  [AssetId.USDT_LIQUID, { id: 'usdt-liquid', coin: 'USDT', network: 'liquid' }],
  [AssetId.BTC, { id: 'btc-bitcoin', coin: 'BTC', network: 'bitcoin' }],
  [AssetId.LBTC, { id: 'btc-liquid', coin: 'BTC', network: 'liquid' }],
]);

/**
 * Convert our AssetId to SideShift's asset identifier.
 * Throws if the asset is not supported by SideShift.
 */
export function toSideShiftAssetId(assetId: AssetId): SideShiftAssetId {
  const mapped = ASSET_TO_SIDESHIFT.get(assetId);
  if (!mapped) {
    throw new SwapProviderError({
      code: SwapProviderErrorCode.PAIR_NOT_SUPPORTED,
      message: `Asset ${assetId} is not supported by SideShift`,
    });
  }
  return mapped;
}

// ============================================
// STATUS MAPPING
// ============================================

export function mapSideShiftStatus(status: SideShiftOrderStatusValue): SwapOrderStatus {
  switch (status) {
    case 'waiting':
    case 'pending':
      return SwapOrderStatus.WAITING;
    case 'processing':
    case 'review':
      return SwapOrderStatus.PROCESSING;
    case 'settling':
      return SwapOrderStatus.SENDING;
    case 'settled':
      return SwapOrderStatus.COMPLETED;
    case 'refund':
      return SwapOrderStatus.FAILED;
    case 'refunding':
      return SwapOrderStatus.REFUNDING;
    case 'refunded':
      return SwapOrderStatus.REFUNDED;
    case 'expired':
      return SwapOrderStatus.EXPIRED;
    default:
      return SwapOrderStatus.PROCESSING;
  }
}

/**
 * Check if a SideShift status is a final (terminal) state.
 *
 * Deliberately includes 'expired' as final, alongside 'settled' and 'refunded' —
 * there's no point polling expired orders, since they can't transition further.
 */
export function isSideShiftFinalStatus(status: SideShiftOrderStatusValue): boolean {
  // Note: 'refund' is NOT final — it transitions to 'refunding' → 'refunded'
  return status === 'settled' || status === 'refunded' || status === 'expired';
}

export function isSideShiftPendingStatus(status: SideShiftOrderStatusValue): boolean {
  return (
    status === 'waiting' ||
    status === 'pending' ||
    status === 'processing' ||
    status === 'review' ||
    status === 'settling'
  );
}

// ============================================
// DECIMAL CONVERSION HELPERS
// ============================================

/**
 * Convert smallest unit (sats) to decimal string for SideShift API.
 *
 * Uses utilsService.units.convertFromSmallestUnit() — NEVER manual division.
 * Output is formatted with `.toFixed(8)` for API serialization consistency.
 *
 * DisplayUnit.BTC is only used for BTC-like assets (BTC, L-BTC).
 * For non-BTC assets like USDt, it's ignored — asset.precision is used instead.
 */
export function toSideShiftDecimal(sats: number, asset: Asset): string {
  const decimalValue = utilsService.units.convertFromSmallestUnit(sats, asset, DisplayUnit.BTC);
  return decimalValue.toFixed(asset.precision);
}

/**
 * Parse decimal string from SideShift API to smallest unit (sats).
 *
 * Uses utilsService.units.convertToSmallestUnit() — NEVER manual multiplication.
 *
 * DisplayUnit.BTC is only used for BTC-like assets (BTC, L-BTC).
 * For non-BTC assets like USDt, it's ignored — asset.precision is used instead.
 */
export function fromSideShiftDecimal(decimalString: string, asset: Asset): number {
  const parsed = parseFloat(decimalString);
  if (isNaN(parsed)) {
    return 0;
  }
  return utilsService.units.convertToSmallestUnit(parsed, asset, DisplayUnit.BTC);
}
