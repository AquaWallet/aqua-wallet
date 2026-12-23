/**
 * SwapOrder — plain in-memory model.
 *
 * Unified shape for all swap types (atomic swaps, peg-in/out, Boltz Lightning,
 * cross-chain). Computed getters preserved so existing consumers (`isPegOrder`,
 * `isActive`, `isTerminal`) keep working.
 */

export interface PegStatusTransaction {
  txHash: string;
  vout: number;
  amount: number;
  status: string;
  txState: 'InsufficientAmount' | 'Detected' | 'Processing' | 'Done';
  txStateCode: number;
  detectedConfs: number;
  totalConfs: number;
  createdAt: number;
  payoutTxid?: string;
}

export interface PegStatusResult {
  orderId: string;
  pegIn: boolean;
  depositAddress: string;
  receiveAddress: string;
  createdAt: number;
  expiresAt: number;
  transactions: PegStatusTransaction[];
}

export class SwapOrder {
  // ─── Core Identifiers ───────────────────────────────────────────────
  orderId!: string;
  walletId!: string;

  // ─── Asset Pair ─────────────────────────────────────────────────────
  fromAsset!: string;
  toAsset!: string;

  // ─── Addresses ──────────────────────────────────────────────────────
  depositAddress!: string;
  depositExtraId?: string;
  settleAddress!: string;
  settleExtraId?: string;

  // ─── Amounts (strings for precision) ────────────────────────────────
  depositAmount!: string;
  settleAmount?: string;

  // ─── Fee Structure ──────────────────────────────────────────────────
  serviceFeeType!: string;
  serviceFeeValue!: string;
  depositNetworkFee?: string;
  settleNetworkFee?: string;

  // ─── Order Metadata ─────────────────────────────────────────────────
  status!: string;
  serviceType!: string;
  swapType!: string;
  orderType!: string;

  // ─── Optional Fields (service-dependent) ────────────────────────────
  refundAddress?: string;
  invoice?: string;
  htlcLocktime?: number;
  pegStatusJson?: PegStatusResult | null;
  lnurlSource?: string;
  receiptUrl?: string;

  // ─── Boltz-Specific Fields ─────────────────────────────────────────
  lnSwapKeyIndex?: number;
  boltzSwapScript?: string;
  lnLockupAmount?: number;

  // ─── Lightning Provider Provenance ─────────────────────────────────
  /**
   * Host this swap was created against, and the provider's name at that time.
   * Both are stamped at creation and never updated: history has to name the
   * provider that actually served a swap, and a claim or refund has to reach
   * the host that holds it, however often the configured provider changes.
   * Undefined on rows written before these columns existed.
   */
  lnApiUrl?: string;
  lnProviderName?: string;

  // ─── Transaction Hashes ─────────────────────────────────────────────
  onchainTxHash?: string;
  payoutTxHash?: string;
  claimTxHash?: string;
  refundTxHash?: string;

  /** The signed claim of a Lightning receive, kept to send again; see markClaimBroadcastAttempt. */
  claimTxHex?: string;

  /** A refund handed to the network but not yet seen back; see markRefundBroadcastAttempt. */
  refundTxHex?: string;

  // ─── Exchange Rate Tracking ─────────────────────────────────────────
  exchangeRate?: string;
  fiatRateAtExecution?: string;
  currencyAtExecution?: string;

  // ─── Error Handling ─────────────────────────────────────────────────
  errorMessage?: string;

  // ─── Timestamps ─────────────────────────────────────────────────────
  createdAt!: Date;
  updatedAt!: Date;
  expiresAt?: Date;

  constructor(init?: Partial<SwapOrder>) {
    if (init) Object.assign(this, init);
  }

  // ─── Computed Properties ────────────────────────────────────────────

  get isPegOrder(): boolean {
    return this.swapType === 'peg_in' || this.swapType === 'peg_out';
  }

  get isPegIn(): boolean {
    return this.swapType === 'peg_in';
  }

  get isActive(): boolean {
    const activeStatuses = [
      'waiting',
      'processing',
      'exchanging',
      'sending',
      'claiming',
      'refunding',
    ];
    return activeStatuses.includes(this.status);
  }

  get isTerminal(): boolean {
    const terminalStatuses = ['completed', 'failed', 'refunded', 'expired', 'abandoned'];
    return terminalStatuses.includes(this.status);
  }
}
