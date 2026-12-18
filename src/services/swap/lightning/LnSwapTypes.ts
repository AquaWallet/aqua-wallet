/**
 * Lightning swap API types
 *
 * TypeScript interfaces for the Boltz-v2-compatible swap API.
 * Reference: https://docs.boltz.exchange/v/api/
 *
 * The API supports two swap types:
 * - Submarine: L-BTC → Lightning (user sends L-BTC, the provider pays the Lightning invoice)
 * - Reverse Submarine: Lightning → L-BTC (user pays Lightning invoice, receives L-BTC)
 */

import { AssetId } from '../../wallet/types';
import { isNonNegativeFinite, isServiceFeePercent } from '../swapLimits';
import type { SwapOrder } from '../../database/models/SwapOrder';
import type { ProviderAvailability } from '../providers/SwapProviderInterface';
import { SwapOrderStatus } from '../types';

// ============================================
// SWAP STATUS
// ============================================

export enum LnSwapStatus {
  CREATED = 'swap.created',
  INVOICE_SET = 'invoice.set',

  INVOICE_PENDING = 'invoice.pending',
  /**
   * Forward swaps: the provider paid the invoice and holds the preimage. The
   * cooperative claim starts here or at `transaction.claim.pending`, whichever
   * the provider sends first - it has been observed sending either.
   */
  INVOICE_PAID = 'invoice.paid',
  INVOICE_SETTLED = 'invoice.settled',
  INVOICE_FAILED = 'invoice.failedToPay',
  INVOICE_EXPIRED = 'invoice.expired',

  TX_MEMPOOL = 'transaction.mempool',
  TX_CONFIRMED = 'transaction.confirmed',
  TX_CLAIM_PENDING = 'transaction.claim.pending',
  TX_CLAIMED = 'transaction.claimed',
  TX_LOCKUP_FAILED = 'transaction.lockupFailed',
  TX_REFUNDED = 'transaction.refunded',
  TX_FAILED = 'transaction.failed',

  SWAP_EXPIRED = 'swap.expired',
  /** Kept so the string reads as final instead of falling through to PROCESSING. */
  SWAP_REFUNDED = 'swap.refunded',

  // Custom states (app-specific)
  SUBMARINE_BROADCASTED = 'submarine.broadcasted',
}

export const LnSwapStatusHelper = {
  /**
   * Check if swap needs to be claimed (reverse swaps only).
   * Includes TX_MEMPOOL to enable claiming as early as possible.
   *
   * 0-conf claiming is safe on Liquid: 1-minute block target, no RBF,
   * and an extremely stable mempool make lockup-tx eviction negligible.
   */
  needsClaim(status: LnSwapStatus): boolean {
    return [
      LnSwapStatus.TX_MEMPOOL,
      LnSwapStatus.TX_CONFIRMED,
      LnSwapStatus.TX_CLAIM_PENDING,
    ].includes(status);
  },

  needsRefund(status: LnSwapStatus): boolean {
    return [
      LnSwapStatus.INVOICE_FAILED,
      LnSwapStatus.INVOICE_EXPIRED,
      LnSwapStatus.TX_LOCKUP_FAILED,
      LnSwapStatus.SWAP_EXPIRED,
    ].includes(status);
  },

  isSuccess(status: LnSwapStatus): boolean {
    return [LnSwapStatus.INVOICE_SETTLED, LnSwapStatus.TX_CLAIMED].includes(status);
  },

  /**
   * Check if swap is in a final state (no more updates expected).
   *
   * Failure/expiry statuses are included because handleStatusUpdate
   * runs refund attempts BEFORE this check. If the refund fails, the
   * caller keeps polling alive so the next tick can retry.
   */
  isFinal(status: LnSwapStatus): boolean {
    return [
      LnSwapStatus.INVOICE_SETTLED,
      LnSwapStatus.TX_CLAIMED,
      LnSwapStatus.TX_REFUNDED,
      LnSwapStatus.SWAP_REFUNDED,
      LnSwapStatus.TX_FAILED,
      LnSwapStatus.INVOICE_FAILED,
      LnSwapStatus.INVOICE_EXPIRED,
      LnSwapStatus.SWAP_EXPIRED,
      LnSwapStatus.TX_LOCKUP_FAILED,
    ].includes(status);
  },
};

// ============================================
// PROVIDER
// ============================================

/** Fallback when the config has not loaded or omits the name keys. */
export const CURRENT_LN_PROVIDER_NAME = 'Indra';

// ============================================
// SWAP KIND
// ============================================

export enum LnSwapKind {
  SUBMARINE = 'submarine',
  REVERSE = 'reversesubmarine',
}

export function getLnSwapKind(order: Pick<SwapOrder, 'fromAsset'>): LnSwapKind {
  return order.fromAsset === AssetId.LIGHTNING ? LnSwapKind.REVERSE : LnSwapKind.SUBMARINE;
}

/** What a manual settlement attempt left behind, read back from the order row. */
export type LnSettlementRetryOutcome = 'settled' | 'pending' | 'failed';

/**
 * What asking a Lightning direction about itself produced.
 *
 * `noConfig` is the setup config never having arrived; `unreachable` carries
 * whether the device was online, because that is what separates "the provider
 * is not there" from "we could not ask".
 */
export type LnDirectionProbe =
  | { outcome: 'noConfig' }
  | { outcome: 'unconfigured' }
  | { outcome: 'served' }
  | { outcome: 'refused' }
  | { outcome: 'unreachable'; deviceOnline: boolean };

/**
 * Verdict for a probed Lightning direction, where `unknown` means we failed to
 * ask and is not a synonym for `blocked`. An unconfigured direction is the
 * provider declining to serve it; so is a host that does not answer while the
 * device is online - on a money flow "unavailable" beats starting a swap that
 * cannot complete.
 */
export function availabilityFromProbe(probe: LnDirectionProbe): ProviderAvailability {
  switch (probe.outcome) {
    case 'served':
      return 'allowed';
    case 'unconfigured':
    case 'refused':
      return 'blocked';
    case 'noConfig':
      return 'unknown';
    case 'unreachable':
      return probe.deviceOnline ? 'blocked' : 'unknown';
  }
}

const AVAILABILITY_TTL_MS = 5 * 60 * 1000;
const AVAILABILITY_RETRY_SOON_MS = 15 * 1000;

/**
 * How long a verdict stands. A host or config that did not answer is asked
 * again soon - a transient error must not read as five minutes of "unavailable".
 */
export function availabilityTtlMs(probe: LnDirectionProbe, value: ProviderAvailability): number {
  if (probe.outcome === 'unreachable' || probe.outcome === 'noConfig' || value === 'unknown') {
    return AVAILABILITY_RETRY_SOON_MS;
  }
  return AVAILABILITY_TTL_MS;
}

/**
 * Whether a provider 404 may write this order off as terminally invalid.
 *
 * A 404 does not prove the swap never existed - it is equally what a host that
 * never served it answers, which is what a provider rotation looks like. So an
 * unknown swap is written off only when nothing is at stake: a submarine
 * lockup that is broadcast and unrefunded, or a reverse invoice the payer has
 * already settled (PROCESSING onward), must stay reachable by the poller.
 */
export function canWriteOffUnknownSwap(
  order: Pick<SwapOrder, 'onchainTxHash' | 'refundTxHash' | 'fromAsset' | 'status'> | null,
): boolean {
  if (!order) {
    return true;
  }
  if (getLnSwapKind(order) === LnSwapKind.REVERSE) {
    return order.status === SwapOrderStatus.WAITING;
  }
  const lockupIsUnresolved = Boolean(order.onchainTxHash) && !order.refundTxHash;
  return !lockupIsUnresolved;
}

// ============================================
// PAIRS / FEES ENDPOINT (v2 API)
// ============================================

/** GET /swap/submarine and GET /swap/reverse: pairs nested as pairs[from][to]. */
export interface LnSwapPairsResponse {
  [fromCurrency: string]: {
    [toCurrency: string]: LnSwapPairInfo;
  };
}

/**
 * Min/max amount limits for a swap direction (satoshis).
 *
 * `minimalBatched` (~100 sats) is the true floor for submarine swaps: amounts in
 * `[minimalBatched, minimal)` are batched by the provider (they skip cooperative
 * claim/close but still settle — see {@link shouldTryCoopSubmarineSwap}). Use
 * `minimalBatched ?? minimal` whenever validating a send amount so the check
 * matches what the swap layer actually accepts.
 */
export interface LnSwapLimits {
  minimal: number;
  maximal: number;
  minimalBatched?: number;
}

/**
 * Pair info from v2 API
 * Structure differs between submarine and reverse endpoints
 */
export interface LnSwapPairInfo {
  hash: string;
  rate: number;
  limits: {
    maximal: number;
    minimal: number;
    maximalZeroConf: number;
    minimalBatched?: number;
  };
  fees: {
    percentage: number;
    // Submarine returns a flat number; reverse returns { lockup, claim }.
    minerFees: number | { claim: number; lockup: number };
  };
}

// ============================================
// SWAP TREE (HTLC SCRIPTS)
// ============================================

export interface LnSwapTree {
  claimLeaf: LnSwapTreeLeaf;
  refundLeaf: LnSwapTreeLeaf;
}

export interface LnSwapTreeLeaf {
  version: number;
  output: string;
}

/**
 * Response from GET /v2/swap/{id}
 */
export interface LnSwapStatusResponse {
  status: LnSwapStatus;
  failureReason?: string;
  transaction?: LnSwapTransactionInfo;
  zeroConfRejected?: boolean;
}

export interface LnSwapTransactionInfo {
  id: string;
  hex?: string;
  eta?: number;
}

// ============================================
// WEBSOCKET
// ============================================

export interface LnSwapWsSubscribe {
  op: 'subscribe';
  channel: 'swap.update';
  args: string[];
}

export interface LnSwapWsUpdate {
  event: 'update';
  channel: 'swap.update';
  args: LnSwapStatusResponse[];
}

/**
 * Frames the provider sends. The subscription ack is `subscribe`; `subscribed`
 * is the older Boltz shape and is kept so both are recognised.
 */
export type LnSwapWsMessage =
  | LnSwapWsUpdate
  | {
      event: 'subscribe' | 'subscribed' | 'pong';
      channel?: string;
    }
  | {
      event: 'error';
      error?: string;
    };

// ============================================
// FEE CONSTANTS
// ============================================

export const LN_SWAP_FEE_CONSTANTS = {
  // Liquid miner fees in satoshis (DiscountCT, absolute at ~0.1 sat/vbyte)
  LIQUID_LOCKUP_MINER_FEE_SATS: 31,
  LIQUID_CLAIM_MINER_FEE_SATS: 19,
  LIQUID_REFUND_MINER_FEE_SATS: 19,
  LIQUID_CLAIM_MINER_FEE_SATS_NON_COOP: 23,
  LIQUID_REFUND_MINER_FEE_SATS_NON_COOP: 23,

  SUBMARINE_PERCENT_FEE: 0.001,
  REVERSE_PERCENT_FEE: 0.0025,
} as const;

export interface LnSwapFeeInfo {
  percentageFee: number;
  minerFee: number;
}

/**
 * Derive the fee pair the user pays for one swap direction from a Boltz
 * pairInfo's live `fees`, falling back to LN_SWAP_FEE_CONSTANTS when the API omits
 * a value or sends one that is not a sane number. Boltz expresses `percentage` as a percent (0.1 → 0.1%), so it is
 * divided by 100 to a fraction; `minerFees` is a flat number for submarine and
 * a { lockup, claim } object for reverse, where the provider deducts `lockup` and our
 * claim transaction pays LIQUID_CLAIM_MINER_FEE_SATS, not the `claim` estimate.
 *
 * Single source of truth for LightningSwapProvider.getQuote() and useLnSwapLimits().
 */
export function deriveLnSwapFees(
  fees: LnSwapPairInfo['fees'] | undefined,
  kind: LnSwapKind,
): LnSwapFeeInfo {
  const submarine = kind === LnSwapKind.SUBMARINE;
  const fallbackPercentFee = submarine
    ? LN_SWAP_FEE_CONSTANTS.SUBMARINE_PERCENT_FEE
    : LN_SWAP_FEE_CONSTANTS.REVERSE_PERCENT_FEE;
  const providerMinerFee = pairMinerFee(
    fees,
    'lockup',
    LN_SWAP_FEE_CONSTANTS.LIQUID_LOCKUP_MINER_FEE_SATS,
  );

  return {
    percentageFee: pairPercentageFee(fees, fallbackPercentFee),
    minerFee: submarine
      ? providerMinerFee
      : providerMinerFee + LN_SWAP_FEE_CONSTANTS.LIQUID_CLAIM_MINER_FEE_SATS,
  };
}

/** The provider deducts its lockup fee here, not the claim fee. */
export function minReverseLockupAmount(
  invoiceAmount: number,
  fees: LnSwapPairInfo['fees'] | undefined,
): number {
  const percentageFee = pairPercentageFee(fees, LN_SWAP_FEE_CONSTANTS.REVERSE_PERCENT_FEE);
  const lockupFee = pairMinerFee(
    fees,
    'lockup',
    LN_SWAP_FEE_CONSTANTS.LIQUID_LOCKUP_MINER_FEE_SATS,
  );
  return Math.max(0, invoiceAmount - Math.ceil(invoiceAmount * percentageFee) - lockupFee);
}

// The pair endpoint is the provider's word: a NaN or a string here would switch off any bound
// computed from it, so a value that is not a sane number falls back to the constant.
function pairPercentageFee(fees: LnSwapPairInfo['fees'] | undefined, fallback: number): number {
  const percent = fees?.percentage;
  return isServiceFeePercent(percent) ? percent / 100 : fallback;
}

function pairMinerFee(
  fees: LnSwapPairInfo['fees'] | undefined,
  feeType: 'lockup' | 'claim',
  fallback: number,
): number {
  const minerFees = fees?.minerFees;
  const minerFee = typeof minerFees === 'number' ? minerFees : minerFees?.[feeType];
  return isNonNegativeFinite(minerFee) ? minerFee : fallback;
}

/**
 * `amount` is the invoice amount in both directions. A submarine swap pays the invoice in full
 * and charges the fees on top of the lockup; a reverse swap deducts them from what is claimed.
 */
export function computeLnSwapAmounts(
  amount: number,
  fees: LnSwapFeeInfo,
  kind: LnSwapKind,
): { serviceFee: number; networkFee: number; receiveAmount: number } {
  // The provider rounds up.
  const serviceFee = Math.ceil(amount * fees.percentageFee);
  const networkFee = fees.minerFee;
  const receiveAmount =
    kind === LnSwapKind.SUBMARINE ? amount : Math.max(0, amount - serviceFee - networkFee);
  return { serviceFee, networkFee, receiveAmount };
}

/** What a broadcast submarine lockup measured; carried on the executed order's `providerData`. */
export interface LnSubmarineLockup {
  lockupAmount: number;
  lockupTxFee: number;
}

/**
 * Everything a Lightning send cost above the invoice: the provider's cut (the lockup above the
 * invoice) plus the fee of our lockup transaction. Undefined unless the lockup exceeds the invoice.
 */
export function lnSendTotalFee(
  lockupAmount: number,
  invoiceAmount: number,
  lockupTxFee: number,
): number | undefined {
  const providerFee = lockupAmount - invoiceAmount;
  return providerFee > 0 ? providerFee + lockupTxFee : undefined;
}

export interface LnReverseLockup {
  lockupAmount: number;
}

export function lnReceiveAmount(lockupAmount: number): number {
  return Math.max(0, lockupAmount - LN_SWAP_FEE_CONSTANTS.LIQUID_CLAIM_MINER_FEE_SATS);
}

/**
 * Batched submarine swaps (amounts between limits.minimalBatched and
 * limits.minimal) cannot be cooperatively claimed/closed by Boltz.
 * Returns false in that range so callers skip the wasted coop attempt.
 */
export function shouldTryCoopSubmarineSwap(params: {
  amount: number;
  limits: LnSwapPairInfo['limits'];
}): boolean {
  const { amount, limits } = params;
  if (limits.minimalBatched == null) return true;
  return amount >= limits.minimal;
}
