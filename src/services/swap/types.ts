import { AssetId } from '../wallet/types';
import { Asset } from '../wallet/types';
import type { AssetVisibility } from '../wallet/assetUtils';
import type { LocalizableError } from '../errors/LocalizableError';

// ============================================
// ENUMS
// ============================================

/**
 * Swap order status - tracks lifecycle of persisted swap orders
 * These are for database persistence (different from SwapFlowState which is for in-memory UI state)
 */
export enum SwapOrderStatus {
  WAITING = 'waiting',
  PROCESSING = 'processing',
  EXCHANGING = 'exchanging',
  SENDING = 'sending',
  /**
   * Lightning receive only: the payer's side is final and the claim is not yet confirmed. The swap
   * stays watched and its keys stay, because a claim that drops from the mempool has to be sent
   * again.
   */
  CLAIMING = 'claiming',
  COMPLETED = 'completed',
  FAILED = 'failed',
  /**
   * Nothing reached the lockup: no broadcast was attempted, or the swap expired and the explorer
   * shows the lockup address never funded. Final; recovery data is kept.
   */
  ABANDONED = 'abandoned',
  REFUNDING = 'refunding',
  REFUNDED = 'refunded',
  EXPIRED = 'expired',
  /** Order ID rejected as invalid by the provider — no further polling */
  INVALID = 'invalid',
}

/** Written to a swap order row in English (rows outlive a language switch); translated on display. */
export enum SwapOrderErrorMessage {
  ORDER_NOT_FOUND = 'Order not found',
  ORDER_ID_REJECTED = 'Order ID rejected by provider',
  SWAP_ID_NOT_FOUND = 'Swap ID not found by provider',
  SWAP_SECRETS_MISMATCH = 'Saved swap secrets do not match the swap',
}

export enum ServiceType {
  /** SideSwap - Atomic swaps (L-BTC ↔ USDt) and peg operations (BTC ↔ L-BTC) */
  SIDESWAP = 'sideswap',
  /** Boltz - Lightning submarine swaps (Lightning ↔ L-BTC) */
  BOLTZ = 'boltz',
  /** SideShift - Cross-chain swaps (external USDT → L-USDT) */
  SIDESHIFT = 'sideshift',
  /** Changelly - Cross-chain swaps alternative */
  CHANGELLY = 'changelly',
}

export enum OrderType {
  FIXED = 'fixed',
  VARIABLE = 'variable',
}

export enum ServiceFeeType {
  FLAT = 'flat',
  PERCENTAGE = 'percentage',
}

export enum SwapType {
  /** Atomic swap via Sideswap (L-BTC <-> USDt, etc.) */
  ATOMIC_SWAP = 'atomic_swap',
  /** Peg-in: BTC -> L-BTC */
  PEG_IN = 'peg_in',
  /** Peg-out: L-BTC -> BTC */
  PEG_OUT = 'peg_out',
  /** Lightning submarine swap via Boltz */
  LIGHTNING_SWAP = 'lightning_swap',
  /** Cross-chain swap via Changelly or SideShift (alt-USDt → L-USDt) */
  CROSS_CHAIN_SWAP = 'cross_chain_swap',
}

/**
 * True for peg operations (PEG_IN/PEG_OUT) — the only swap types with a Bitcoin on-chain leg.
 */
export function isPegOrder(swapType: SwapType | null | undefined): boolean {
  return swapType === SwapType.PEG_IN || swapType === SwapType.PEG_OUT;
}

/**
 * Swap flow state — ephemeral, in-memory UI session state.
 * Tracks the lifecycle of a single swap operation from quote to completion.
 *
 * Different from SwapOrderStatus, which is persistent DB state for order tracking.
 */
export enum SwapFlowState {
  IDLE = 'idle',
  FETCHING_QUOTE = 'fetching_quote',
  QUOTE_READY = 'quote_ready',
  PENDING_EXECUTION = 'pending_execution',
  EXECUTING = 'executing',
  BROADCASTING = 'broadcasting',
  SUCCESS = 'success',
  FAILED = 'failed',
}

export enum PegState {
  INSUFFICIENT_AMOUNT = 'InsufficientAmount',
  /** Deposit detected, waiting for confirmations */
  DETECTED = 'Detected',
  PROCESSING = 'Processing',
  DONE = 'Done',
}

// ============================================
// INTERFACES
// ============================================

/**
 * Swap quote from provider
 *
 * `T` types `providerData` for callers that know which provider they're dealing
 * with (e.g. a provider's own `getQuote`/`executeSwap`); provider-agnostic code
 * (SwapService, hooks, screens) uses the default and treats it as opaque.
 */
export interface SwapQuote<T = Record<string, unknown>> {
  id: string;
  type: SwapType;
  sendAsset: Asset;
  receiveAsset: Asset;
  sendAmount: number;
  /** In receiveAsset's smallest unit, after fees. */
  receiveAmount: number;
  /** Receive per 1 send, accounting for precision. */
  exchangeRate: number;
  /**
   * What the provider deducts before paying out, already reflected in `receiveAmount`. On a peg
   * this is *their* transaction's fee — never the one we broadcast; see `depositTxFee`.
   */
  networkFee: number;
  serviceFee: number;
  includedFeePercent?: number;
  /**
   * Denomination of `serviceFee`. Defaults to `sendAsset`. Market atomic `server_fee` is in the
   * market's fee asset (L-BTC), which may differ from the send asset.
   */
  serviceFeeAsset?: Asset;
  /**
   * Denomination of `networkFee` for atomic/lightning. Defaults to L-BTC. Pegs pick chain assets
   * in the fee breakdown instead of this field.
   */
  networkFeeAsset?: Asset;
  /** Sat/vB behind `networkFee`. Peg-out only — a peg-in withholds a flat fee, not a rate. */
  settlementFeeRate?: number;
  /** Minimum allowed send amount in satoshis */
  minAmount: number;
  maxAmount: number;
  /** Unix ms. */
  expiresAt: number;
  /** Full-balance sweep ("Send Max") — peg-only. */
  isSendAll?: boolean;
  /**
   * Cost of the transaction we broadcast. Paid ON TOP — the deposit address receives exactly
   * `sendAmount` — so unlike `networkFee` it is not in `receiveAmount` and must be added when
   * totalling. Undefined until measured, and when we broadcast nothing.
   */
  depositTxFee?: DepositTxFee;
  /** Provider-specific data (peg address, etc.) */
  providerData?: T;
}

/** On-chain cost of the transaction AQUA itself signs and broadcasts to fund a swap. */
export interface DepositTxFee {
  /** Fee in satoshis, denominated in the send asset's network currency. */
  amount: number;
  /** Sat/vB the dry run used. Reused at execute time, so a cache refresh cannot move a sweep. */
  feeRate: number;
}

/**
 * Swap order - represents an in-progress or completed swap
 *
 * `T` types `providerData` the same way as {@link SwapQuote} — narrow it locally
 * inside a provider's own methods, leave it defaulted everywhere else.
 */
export interface SwapOrder<T = Record<string, unknown>> {
  id: string;
  quote: SwapQuote;
  status: SwapFlowState;
  /** Unix ms. */
  createdAt: number;
  /** Unix ms. */
  updatedAt: number;
  txHash?: string;
  errorMessage?: string;
  /** Typed, self-localizing error when failed (in-memory only; not persisted). */
  error?: LocalizableError;
  /** Provider's order ID (e.g., SideSwap order_id) */
  serviceOrderId?: string;
  /** Address (or Lightning invoice, for Boltz reverse swaps) where the user deposits funds; a peg address for peg operations. */
  depositAddress?: string;
  settleAddress?: string;
  /** Refund address on the DEPOSIT chain (provided by caller when AQUA holds keys for that chain) */
  refundAddress?: string;
  /** Unix ms. */
  expiresAt?: number;
  providerData?: T;
  /** Set by Lightning execution; false means no lockup broadcast was attempted. */
  paymentDispatched?: boolean;
  paymentNeedsNewInvoice?: boolean;
}

export interface SwapValidationError {
  code: string;
  message: string;
  field?: string;
}

export interface SwapValidationResult {
  isValid: boolean;
  errors: SwapValidationError[];
}

export type CrossChainQuoteMode = 'fixed' | 'variable';

export interface GetQuoteParams {
  sendAsset: Asset;
  receiveAsset: Asset;
  sendAmount: number;
  /**
   * When true, sendAmount represents what the recipient should receive (settle amount).
   * The provider calculates the required deposit amount (higher, to cover fees).
   * Default: false (sendAmount = deposit amount, fees deducted from recipient).
   */
  senderPaysFees?: boolean;
  /**
   * Cross-chain quote mode.
   * - 'fixed' (default): lock the rate at quote time. Requires a refund address on the
   *   deposit chain at execution. Used by the send flow.
   * - 'variable': do not lock the rate; order executes at whatever rate applies on deposit.
   *   No refund address required. Used by the receive flow.
   */
  mode?: CrossChainQuoteMode;
  /** Full-balance sweep ("Send Max") — peg-only. */
  isSendAll?: boolean;
}

export interface ValidateSwapParams {
  sendAsset: Asset;
  receiveAsset: Asset;
  sendAmount: number;
  availableBalance: number;
  quote?: SwapQuote;
}

// ============================================
// SWAP PAIRS MATRIX
// ============================================

/**
 * Asset swappability matrix
 * Defines which assets can be swapped to which other assets
 */
export const SWAP_PAIRS: Record<AssetId, Asset[]> = {
  [AssetId.BTC]: [Asset.fromId(AssetId.LBTC), Asset.fromId(AssetId.USDT_LIQUID)],
  // L-BTC can peg to BTC or swap to Liquid assets (order = receive-dropdown order)
  [AssetId.LBTC]: [
    Asset.fromId(AssetId.BTC),
    Asset.fromId(AssetId.USDT_LIQUID),
    Asset.fromId(AssetId.DEPIX),
    Asset.fromId(AssetId.EURX),
    Asset.fromId(AssetId.MEXAS),
  ],
  [AssetId.USDT_LIQUID]: [
    Asset.fromId(AssetId.LBTC),
    Asset.fromId(AssetId.DEPIX),
    Asset.fromId(AssetId.BTC),
  ],
  [AssetId.DEPIX]: [Asset.fromId(AssetId.LBTC), Asset.fromId(AssetId.USDT_LIQUID)],
  [AssetId.EURX]: [Asset.fromId(AssetId.LBTC)],
  [AssetId.MEXAS]: [Asset.fromId(AssetId.LBTC)],
  [AssetId.LIGHTNING]: [Asset.fromId(AssetId.LBTC)],
  [AssetId.USDT_ETH]: [Asset.fromId(AssetId.USDT_LIQUID)],
  [AssetId.USDT_TRX]: [Asset.fromId(AssetId.USDT_LIQUID)],
  [AssetId.USDT_BEP]: [Asset.fromId(AssetId.USDT_LIQUID)],
  [AssetId.USDT_SOL]: [Asset.fromId(AssetId.USDT_LIQUID)],
  [AssetId.USDT_POL]: [Asset.fromId(AssetId.USDT_LIQUID)],
  [AssetId.USDT_TON]: [],
  [AssetId.USDT_TETHER]: [],
  [AssetId.UNKNOWN]: [],
};

/**
 * Swap assets that are defined in SWAP_PAIRS but hidden from the Swap UI until SideSwap
 * confirms a tradable market.
 *
 * Single source of truth: removing an entry here re-enables it across the deliver and
 * receive lists at once. MEX is checked BEFORE the SideSwap registry test because MEX can
 * legitimately appear in the registry while still lacking liquidity.
 */
export const HIDDEN_SWAP_ASSETS: ReadonlySet<AssetId> = new Set([AssetId.MEXAS]);

export function isHiddenSwapAsset(id: AssetId): boolean {
  return HIDDEN_SWAP_ASSETS.has(id);
}

// ============================================
// HELPER FUNCTIONS
// ============================================

export function canSwap(from: Asset, to: Asset): boolean {
  const availablePairs = SWAP_PAIRS[from.id];
  return availablePairs?.some(a => a.id === to.id) ?? false;
}

export function getSwapPairsFor(asset: Asset): Asset[] {
  return SWAP_PAIRS[asset.id] ?? [];
}

export function getDefaultSwapPair(
  deliverOptions: readonly Asset[],
  getReceiveOptions: (deliver: Asset) => readonly Asset[],
  getSpendable: (asset: Asset) => number,
): { deliver: Asset; receive: Asset } {
  const lbtc = Asset.fromId(AssetId.LBTC);
  const deliver =
    getSpendable(lbtc) > 0 ? lbtc : deliverOptions.find(a => getSpendable(a) > 0) ?? lbtc;
  return { deliver, receive: getDefaultSwapReceive(deliver, getReceiveOptions(deliver)) };
}

export function getDefaultSwapReceive(deliver: Asset, receiveOptions: readonly Asset[]): Asset {
  const defaults = receiveOptions.filter(receive => !isBtcLusdtShiftPair(deliver, receive));
  return defaults.find(a => a.isUsdtLiquid()) ?? defaults[0] ?? Asset.fromId(AssetId.USDT_LIQUID);
}

/**
 * Pairs Instant Swaps cannot execute (no L-BTC leg for `getSwapAssetLiquidId`).
 * While USE_INSTANT_ATOMIC_SWAPS is false the Swap UI offers these unconditionally;
 * the helper remains for tests / documentation of Instant's constraint.
 */
export function isMarketOnlySwapPair(from: Asset, to: Asset): boolean {
  return (
    (from.isUsdtLiquid() && to.id === AssetId.DEPIX) ||
    (from.id === AssetId.DEPIX && to.isUsdtLiquid())
  );
}

export function isBtcLusdtShiftPair(from: Asset, to: Asset): boolean {
  return (from.isBTC() && to.isUsdtLiquid()) || (from.isUsdtLiquid() && to.isBTC());
}

/**
 * Whether an asset should appear in the Swap tab's deliver/receive lists.
 *
 * Composes two gates — what the wallet shows (`useAssetVisibility`) ∩ the SideSwap asset registry
 * (minus MEX) — with two deliberate deviations documented inline:
 * - BTC/L-BTC are always shown (peg backbone) so the default pair never breaks while loading.
 * - L-USDt is not registry-gated, so a registry-fetch failure can't hide the L-BTC ↔ L-USDt flow.
 */
export function isSwapAssetVisible(
  asset: Asset,
  visibility: Pick<AssetVisibility, 'isVisible'>,
  sideSwapAssetIds: Set<string> | null,
): boolean {
  if (asset.isBTC() || asset.isLBTC()) {
    return true;
  }
  if (isHiddenSwapAsset(asset.id)) {
    return false;
  }
  if (asset.isUsdtLiquid()) {
    return visibility.isVisible(asset);
  }
  if (!visibility.isVisible(asset)) {
    return false;
  }
  return sideSwapAssetIds ? sideSwapAssetIds.has(asset.toLiquidId()) : false;
}

export function getSwapType(from: Asset, to: Asset): SwapType | null {
  if (from.isBTC() && to.isLBTC()) {
    return SwapType.PEG_IN;
  }

  if (from.isLBTC() && to.isBTC()) {
    return SwapType.PEG_OUT;
  }

  if ((from.isLBTC() && to.isLightning()) || (from.isLightning() && to.isLBTC())) {
    return SwapType.LIGHTNING_SWAP;
  }

  // Cross-chain swap: alt-USDt → L-USDt (receive) or L-USDt → alt-USDt (send)
  if ((from.isAltUsdt() && to.isUsdtLiquid()) || (from.isUsdtLiquid() && to.isAltUsdt())) {
    return SwapType.CROSS_CHAIN_SWAP;
  }

  if (isBtcLusdtShiftPair(from, to)) {
    return SwapType.CROSS_CHAIN_SWAP;
  }

  if (canSwap(from, to)) {
    return SwapType.ATOMIC_SWAP;
  }

  return null;
}

export function getSwappableAssets(): Asset[] {
  return Object.entries(SWAP_PAIRS)
    .filter(([, pairs]) => pairs.length > 0)
    .map(([id]) => Asset.fromId(id as AssetId))
    .filter((a): a is Asset => a !== null);
}

/**
 * Get the non-LBTC asset's Liquid ID for a swap pair.
 * Used for SideSwap atomic swap subscriptions which require the non-LBTC asset ID.
 * Returns null if neither asset has a valid Liquid ID mapping.
 */
export function getSwapAssetLiquidId(sendAsset: Asset, receiveAsset: Asset): string | null {
  if (sendAsset.isLBTC()) {
    return receiveAsset.toLiquidId();
  }
  if (receiveAsset.isLBTC()) {
    return sendAsset.toLiquidId();
  }
  return null;
}
