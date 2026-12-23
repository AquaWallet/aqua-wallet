import type { Asset, AssetId } from '../wallet/types';
import type { DisplayUnit } from '../utils/units';
import type { CurrencyCode } from '../utils/types';
import type { SwapFeeBreakdown } from '../swap/swapFeeBreakdown';

/** Rate + currency captured once at Confirm Send — the only source for "Value at Time". */
export interface FiatRateSnapshot {
  rate: number;
  currency: CurrencyCode;
}

/**
 * Transaction metadata type classification
 *
 * Provider-agnostic — describes the operation type, not who performed it.
 * The swap provider identity is already stored in swap_orders.service_type.
 * Adding a new swap provider requires zero changes here.
 */
export enum TransactionMetadataType {
  SEND = 'send',
  SWAP = 'swap',
  PEG_IN = 'peg_in',
  PEG_OUT = 'peg_out',
  SUBMARINE_SWAP = 'submarine_swap',
  REVERSE_SWAP = 'reverse_swap',
  REFUND = 'refund',
  SEND_FAILED = 'send_failed',
  CHIP_SWEEP = 'chip_sweep',
}

export type TransactionNetwork = 'bitcoin' | 'liquid';

/**
 * Confirmations required before a transaction is considered final
 * (no longer pending) on each network.
 */
export const REQUIRED_CONFIRMATIONS: Record<TransactionNetwork, number> = {
  bitcoin: 1,
  liquid: 1,
};

/**
 * Context for creating a minimal metadata record when setting a note
 * on a transaction that has no existing metadata (e.g., old transactions
 * from before this feature was added).
 */
export interface SetNoteCreateContext {
  assetId: AssetId;
  network: TransactionNetwork;
  /** Transaction type (defaults to SEND if not provided) */
  txType?: TransactionMetadataType;
}

export interface TransactionMetadataInput {
  txHash: string;
  /** Wallet BIP32 fingerprint (8-char hex) */
  walletId: string;
  assetId: AssetId;
  network: TransactionNetwork;
  txType: TransactionMetadataType;
  /** Exact address the user entered/scanned — preserved verbatim (e.g. Liquid confidential form) */
  receiveAddress?: string;
  /** Links to swap_orders.order_id for swap/peg transactions */
  swapOrderId?: string;
  note?: string;
  /** BTC/fiat rate at transaction time (string for precision) */
  fiatRateAtExecution?: string;
  currencyAtExecution?: string;
  /** Taxi only: fee in the transaction's own asset (smallest units, stringified) */
  assetFee?: string;
  /** `value,assetId,amountBlinder,assetBlinder` runs for outputs GDK cannot unblind, appended to the unblinded link */
  blindingData?: string;
}

/** Metadata written from outside the app's own flows, with its own timestamps (epoch ms). */
export interface ImportedTransactionMetadata extends TransactionMetadataInput {
  createdAt: number;
  updatedAt: number;
}

/**
 * Transaction (UI view-model) — display shape built by the transaction hooks,
 * carrying pre-formatted, locale-aware strings alongside raw values.
 */
export enum TransactionType {
  SEND = 'send',
  RECEIVE = 'receive',
  SWAP = 'swap',
  FEE = 'fee',
  REDEPOSIT = 'redeposit',
  PEG = 'peg',
  INSUFFICIENT_FUNDS = 'insufficientFunds',
}

export type FeePurpose = 'send' | 'receive';

export interface Transaction {
  id: string;
  type: TransactionType;
  timestamp: number; // Milliseconds since epoch (serializable for navigation)
  amount: number; // Raw sats, signed (negative for outgoing sends)
  // Pre-formatted, already sign-baked (see displayUtils.transactionSignMode): '-' for
  // SEND/SWAP/PEG when negative, never for RECEIVE/FEE/REDEPOSIT (e.g., "-0.00123456").
  amountFormatted: string;
  amountCompactFormatted: string; // Same sign convention as amountFormatted, compact for list rows (2dp stablecoin)
  displayUnit?: DisplayUnit;
  fiatAmount?: string; // Same sign convention as amountFormatted, e.g., "-$45.67"
  fiatAmountUnsigned?: string; // Same magnitude as fiatAmount, never signed — for valuation rows (e.g., "Value at Time"), e.g., "$45.67"
  isPending: boolean;
  isFailed?: boolean;
  asset: Asset;

  // For swap transactions
  fromAsset?: Asset;
  toAsset?: Asset;
  fromAssetTicker?: string;
  toAssetTicker?: string;
  fromAmount?: number; // Raw sats, swap/peg from-side amount (always negative — an outflow)
  fromAmountFormatted?: string; // Pre-formatted, always signed '-' (from-leg is always an outflow)
  toAmount?: number; // Raw sats, swap/peg to-side amount (always positive — an inflow)
  toAmountFormatted?: string; // Pre-formatted, always signed '+' (to-leg is always an inflow)

  /** Swept off a physical Bitcoin Chip rather than received from someone. */
  isChipSweep?: boolean;

  // For send transactions
  isTopUp?: boolean;
  dcFundedAddress?: string;
  recipientGetsAmount?: number; // Raw sats — amount recipient actually receives (after fees)
  recipientGetsFormatted?: string; // Pre-formatted without ticker (e.g., "0.00099")
  recipientGetsTicker?: string;
  recipientGetsDisplayUnit?: DisplayUnit; // Unit used to format "Recipient gets"; undefined means the global display unit.
  receiveAddress?: string;
  feeAmount?: number;
  feeFormatted?: string; // Pre-formatted fee with ticker (e.g., "0.00001234 BTC")
  feeAmountFiat?: string;
  isTaxiFee?: boolean;
  canRbf?: boolean;
  blindingUrl?: string; // For Liquid transactions - URL to view unblinded tx

  // For fee transactions (TransactionType.FEE)
  /**
   * When set, this L-BTC transaction is the network fee paid for sending or receiving
   * this (non-L-BTC) asset on Liquid, e.g. the L-BTC fee for a USDt send.
   */
  feeForAsset?: Asset;
  feePurpose?: FeePurpose;

  // For swap/peg transactions
  /**
   * Every fee the operation cost, attributed to the chain that took it. Present on both legs of
   * a peg — one operation, one breakdown — so a receipt can show the same figures the review
   * screen did instead of just the on-chain fee of the leg being viewed.
   */
  feeBreakdown?: SwapFeeBreakdown;
  provider?: string; // Swap provider display name (e.g., "SideSwap")
  serviceType?: string; // ServiceType enum value (e.g., "sideswap") — for support URL lookup
  orderId?: string;
  depositAddress?: string;
  refundTxHash?: string;
  isRefund?: boolean;
  /** LNURL source the user typed (lightning address / LNURL / LUD-17 URL), Lightning sends only. */
  lnurlSource?: string;
  /** LNURL `successAction.url` from the provider */
  receiptUrl?: string;
  note?: string;
  /** Rate/currency snapshot from send; raw fields stay in the persistence models. */
  fiatRateSnapshot?: FiatRateSnapshot;

  swapIconAsset?: Asset;

  // Raw data
  txHash?: string;
  blockHeight?: number;
  confirmations?: number;
}
