/**
 * Lightning swap provider (Lightning <-> L-BTC), against whichever swap host
 * the setup config names.
 *
 * - Submarine swap: L-BTC → Lightning (user sends L-BTC, the provider pays the Lightning invoice)
 * - Reverse submarine swap: Lightning → L-BTC (user pays invoice, receives L-BTC)
 *
 * Orders live in the unified SwapOrder table; keys and preimages in secure storage.
 */

import type { NetworkService } from '../../network/NetworkService';
import { GdkError, NETWORK_NOT_INITIALIZED } from '../../gdk/errors';
import type { GdkCreateTransactionResult } from '../../gdk/models/GdkConfig';
import { withFeeEstimateTimeout } from '../../wallet/feeEstimateTimeout';
import {
  SwapQuote,
  SwapOrder,
  SwapType,
  SwapFlowState,
  SwapOrderStatus,
  SwapOrderErrorMessage,
  ServiceType,
  OrderType,
  ServiceFeeType,
  GetQuoteParams,
} from '../types';
import { SwapProviderError, SwapProviderErrorCode, classifyLightningSwapError } from '../errors';
import { isLocalizableError } from '../../errors/LocalizableError';
import { errorMessage } from '../../errors/errorMessage';
import { EsploraBroadcastRejectedError, esploraErrorForLog } from '../../esplora/esploraErrors';
import { HttpError } from '../../http/HttpClient';
import { lwkService } from '../../lwk/LwkService';
import { LwkNetworkType } from '../../lwk/LwkTypes';
import { getElectrumConfig } from '../../lwk/LwkConfig';
import { BaseSwapProvider, type ProviderAvailability } from './SwapProviderInterface';
import { TtlCache } from '../../../utils/TtlCache';
import { connectivityService } from '../../connectivity/ConnectivityService';
import { featureFlagsService } from '../../settings/FeatureFlagsService';
import { FeatureFlagKeys } from '../../settings/keys';
import { logger } from '../../../utils/logger';
import { AssetId, AssetLiquidId } from '../../wallet/types';
import {
  getLnSwapClient,
  getLnSwapClientForHost,
  resetLnSwapClient,
  type LnSwapClient,
  LnSwapSocket,
  getLnSwapSocket,
  lnSwapKeyStorage,
  allocateLnSwapKeyIndex,
  LnSwapSignError,
  LnSwapBroadcastError,
  LnSwapPostBroadcastError,
  LnSwapLockupNotFoundError,
  LnSwapLockupRejectedError,
  LnSwapSecretsMismatchError,
  LN_SWAP_FEE_CONSTANTS,
  getLnSwapReferralId,
  getLnSwapApiUrl,
  requireLnSwapApiUrl,
  LnSwapStatus,
  LnSwapStatusHelper,
  LnSwapKind,
  LnSwapStatusResponse,
  shouldTryCoopSubmarineSwap,
  deriveLnSwapFees,
  computeLnSwapAmounts,
  maxSubmarineLockupAmount,
  isSubmarineLockupApproved,
  verifyLnSwapSecrets,
  minReverseLockupAmount,
  type LnSwapFeeInfo,
  type LnSwapPairInfo,
  type LnSubmarineLockup,
  type LnReverseLockup,
  getLnSwapKind,
  canWriteOffUnknownSwap,
  availabilityFromProbe,
  availabilityTtlMs,
  getLnProviderName,
  type LnDirectionProbe,
  type LnSwapNetwork,
  type LnSettlementRetryOutcome,
} from '../lightning';
import { lnSwapNativeService } from '../lightning/LnSwapNativeService';
import {
  broadcastLnSwapTx,
  findLnSwapLockupSpend,
  hasLnSwapLockupHistory,
  isSubmarineLockupClaimed,
  type LnSwapLockupSpend,
} from '../lightning/lnSwapLockupSpend';
import { invoiceAmountMsats } from '../../address/bolt11';
import {
  lnSwapPollDelay,
  LN_SWAP_AUTOMATIC_RETRY_WINDOW_MS,
  LN_SWAP_POLL_BASE_MS,
  LN_SWAP_POLL_MAX_MS,
} from '../lightning/lnSwapRetrySchedule';
import {
  checkLightningSendAmount,
  checkLightningReceiveAmount,
} from '../../lightning/lightningLimits';
import { swapOrderStorage, TERMINAL_STATUSES } from '../SwapOrderStorage';
import { hasMismatchedSwapSecrets } from '../swapOrderUtils';
import type { SwapOrder as DbSwapOrder } from '../../database/models/SwapOrder';
import { appService } from '../../appService';
import { secureStorage } from '../../storage/SecureStorageService';
import { SecureStorageKeys } from '../../storage/StorageKeys';
import { lockupDryRunAddress } from '../lightning/lockupDryRunAddress';

const LOG_TAG = 'LightningSwapProvider';

/**
 * Active polling entry
 */
interface PollingEntry {
  swapId: string;
  kind: LnSwapKind;
  /** Host stamped on the order; absent for rows written before it was recorded. */
  apiUrl?: string;
  /** Order creation, epoch ms: the end of automatic retries follows this age. */
  createdAt: number;
  /** Fetches made in the current series; the delay doubles with each (`lnSwapPollDelay`). */
  attempt: number;
  /** Earliest tick allowed to fetch again. */
  nextDueAt: number;
  /** Last provider status the handler took; unset until the first answer. */
  lastStatus?: LnSwapStatus;
  intervalId: ReturnType<typeof setInterval>;
}

/** `quote.providerData` shape getQuote writes; `pairFees` is read back at reverse creation. */
interface LnSwapQuoteProviderData {
  isSubmarineSwap: boolean;
  percentageFee: number;
  pairFees: LnSwapPairInfo['fees'];
}

// For receives stored before the promised lockup was (Flutter imports and earlier aqua-neo builds).
// Remove once none can be in flight.
const LEGACY_LOCKUP_FEE_ALLOWANCE = 100;

function legacyReverseLockupFloor(order: DbSwapOrder): number | null {
  const invoiceAmount = parseInt(order.depositAmount, 10);
  if (!Number.isFinite(invoiceAmount)) return null;
  return Math.max(
    0,
    minReverseLockupAmount(invoiceAmount, undefined) - LEGACY_LOCKUP_FEE_ALLOWANCE,
  );
}

/**
 * `quote.providerData` shape executeSubmarineSwap reads — attached externally
 * (swapService.createSubmarineSwap) after getQuote runs, so it's
 * a separate contract from LnSwapQuoteProviderData even though it shares the same field.
 */
export interface LnSubmarineExecutionData {
  invoice: string;
  maxTotal?: number;
  retrySwapId?: string;
  lnurlSource?: string;
  receiptUrl?: string;
  /** Absent only for the dev plugin, whose lockup is bounded by the quote's own fees. */
  approvedFees?: LnSwapFeeInfo;
}

export type ApprovedLnSubmarineExecution = LnSubmarineExecutionData & {
  approvedFees: LnSwapFeeInfo;
};

// NaN without a quoted fee, so every lockup is refused.
function quotedLnSwapFees(quote: SwapQuote): LnSwapFeeInfo {
  const quoted = quote.providerData as Partial<LnSwapQuoteProviderData> | undefined;
  return { percentageFee: quoted?.percentageFee ?? NaN, minerFee: quote.networkFee };
}

export class LightningSwapProvider extends BaseSwapProvider {
  /** The implementation, not the service: whoever serves a swap is named on the order. */
  readonly name = 'Lightning';

  private _liquidNetwork: NetworkService | null = null;
  private ws: LnSwapSocket;
  private activePolling = new Map<string, PollingEntry>();

  /** Submarine swaps whose cooperative signature the provider accepted; not re-sent while its status catches up. */
  private submarineCoopCloseDone = new Set<string>();

  // One settlement per swap at a time: the socket and the poller deliver the
  // same status, and two refunds would spend the same lockup outpoint.
  private submarineCoopCloseInFlight = new Set<string>();
  private claimInFlight = new Set<string>();
  private refundInFlight = new Set<string>();

  /** Swaps the provider has disowned while funds are at stake - warned about once, not per tick. */
  private unknownSwapWarned = new Set<string>();

  /**
   * The process-wide socket outlives any single initialize(), which re-runs on
   * every wallet reconnect; handlers attach once or one status frame would
   * start N overlapping runs of the same database work.
   */
  private wsListenersAttached = false;

  /** Per direction: submarine and reverse are configured separately. */
  private readonly availability = new TtlCache<LnSwapKind, ProviderAvailability>();

  constructor() {
    super();
    this.ws = getLnSwapSocket();
    // Verdicts and cached pairs describe the hosts of the config that was
    // current when they were fetched.
    featureFlagsService.subscribeRemoteSetup(() => {
      this.availability.clear();
      resetLnSwapClient();
    });
    logger.log(LOG_TAG, 'Created');
  }

  /**
   * Initialize with network services
   */
  initialize(liquidNetwork: NetworkService): void {
    this._liquidNetwork = liquidNetwork;
    this.ready = true;
    this.setupWebSocketListeners();
    logger.log(LOG_TAG, 'Initialized with Liquid network service');
  }

  /**
   * Setup WebSocket event listeners
   */
  private setupWebSocketListeners(): void {
    if (this.wsListenersAttached) return;
    this.wsListenersAttached = true;

    this.ws.on('statusUpdate', async (swapId: string, status: LnSwapStatusResponse) => {
      await this.handleStatusUpdate(swapId, status);
    });

    this.ws.on('disconnected', () => {
      // WebSocket disconnected - polling will handle updates
      logger.warn(LOG_TAG, 'WebSocket disconnected');
    });
  }

  /** Open the status socket; polling covers every swap while it is down. */
  async connect(): Promise<void> {
    try {
      await this.ws.connect();
      if (this.ws.isConnected) {
        logger.log(LOG_TAG, 'Connected to the swap WebSocket');
      } else {
        logger.warn(LOG_TAG, 'Swap WebSocket not connected - status updates rely on polling');
      }
    } catch (error) {
      // WebSocket connection is optional - we can fall back to polling
      logger.warn(LOG_TAG, 'WebSocket connection failed, will use polling', error);
    }
  }

  /**
   * Resume monitoring after app returns to foreground.
   *
   * Reconnects the WebSocket (if stale/disconnected) and re-scans the
   * database for active Lightning swap orders that may have progressed while JS
   * timers were suspended in background.
   */
  async resumeMonitoring(): Promise<void> {
    logger.log(LOG_TAG, 'Resuming monitoring after foreground');

    // A config that failed to load at startup is asked for again here. The
    // socket follows it by itself; the pollers are re-armed below.
    await featureFlagsService.ensureRemoteSetup();

    if (!this.ws.isConnected) {
      this.connect().catch(error => {
        logger.warn(LOG_TAG, 'WS reconnect on resume failed', error);
      });
    }

    await this.resumePollingForActiveOrders();
  }

  async disconnect(): Promise<void> {
    this.stopAllPolling();
    this.ws.disconnect();
    this.submarineCoopCloseDone.clear();
    this.submarineCoopCloseInFlight.clear();
    this.claimInFlight.clear();
    this.refundInFlight.clear();
    this.unknownSwapWarned.clear();
    logger.log(LOG_TAG, 'Disconnected');
  }

  /**
   * Whether this direction can be used right now. This measures reachability,
   * not release status: keeping a working direction closed is a product
   * decision that wants a remote flag on top.
   */
  async checkDirectionAvailability(kind: LnSwapKind): Promise<ProviderAvailability> {
    return this.availability.get(kind, async () => {
      const probe = await this.probeDirection(kind);
      const value = availabilityFromProbe(probe);
      logger.log(LOG_TAG, `Availability for ${kind}: ${value} (${probe.outcome})`);
      return { value, ttlMs: availabilityTtlMs(probe, value) };
    });
  }

  private async probeDirection(kind: LnSwapKind): Promise<LnDirectionProbe> {
    if (getLnSwapApiUrl(kind) === undefined) {
      // A config we never received is not the provider declining a direction.
      await featureFlagsService.ensureRemoteSetup();
      if (!featureFlagsService.hasRemoteSetup()) {
        return { outcome: 'noConfig' };
      }
      if (getLnSwapApiUrl(kind) === undefined) {
        return { outcome: 'unconfigured' };
      }
    }

    try {
      const pair = await getLnSwapClient(kind).getPairInfo();
      return pair ? { outcome: 'served' } : { outcome: 'refused' };
    } catch (error) {
      logger.warn(LOG_TAG, `Availability probe for ${kind} failed`, error);
      return { outcome: 'unreachable', deviceOnline: connectivityService.getIsConnected() };
    }
  }

  /**
   * Get current wallet ID for database persistence
   */
  private getWalletId(): string {
    const wallet = appService.getCurrentWallet();
    if (!wallet) {
      throw new Error('No wallet selected');
    }
    return wallet.id;
  }

  /**
   * The wallet's own mnemonic plus a per-swap index. The native layer runs
   * BIP85 over the mnemonic and derives `m/44/0/0/0/{index}` (rust-boltz
   * `KeyPair::generate`), so every swap key is recoverable from the seed phrase
   * and the index stored on the order. Do not derive BIP85 here as well: a
   * doubly-derived key cannot be recovered by standard boltz-client derivation.
   */
  private async getSwapKeyMaterial(walletId: string): Promise<{ mnemonic: string; index: number }> {
    const mnemonic = await secureStorage.get(SecureStorageKeys.walletMnemonic(walletId));
    if (!mnemonic) {
      throw new Error(`No mnemonic for wallet ${walletId}`);
    }
    return { mnemonic, index: await allocateLnSwapKeyIndex(walletId) };
  }

  /**
   * Chain reader settings for a native swap call. Keyed by network only: a
   * swap pinned to a since-retired Electrum server would be unclaimable.
   */
  private getChainConfig(): { network: LnSwapNetwork; electrumUrl: string } {
    const networkType = lwkService.getNetworkType();
    return {
      network: networkType === LwkNetworkType.TESTNET ? 'LiquidTestnet' : 'Liquid',
      electrumUrl: getElectrumConfig(networkType).url,
    };
  }

  /** The host that holds a swap: stamped at creation, or the configured one for rows written before that. */
  private hostForOrder(order: DbSwapOrder): string {
    return order.lnApiUrl ?? requireLnSwapApiUrl(getLnSwapKind(order));
  }

  private clientFor(kind: LnSwapKind, apiUrl?: string): LnSwapClient {
    return apiUrl ? getLnSwapClientForHost(kind, apiUrl) : getLnSwapClient(kind);
  }

  /**
   * Get pair info for Liquid-Lightning swaps
   */
  /** Runs the provider's create call; only a failure in there is the provider refusing. */
  private async createAtProvider<T>(kind: LnSwapKind, create: () => Promise<T>): Promise<T> {
    try {
      return await create();
    } catch (error) {
      throw classifyLightningSwapError(error, { provider: getLnProviderName(kind) });
    }
  }

  /**
   * Whether a submarine swap's amount qualifies for cooperative claim/close.
   *
   * Submarine swaps with amounts in [minimalBatched, minimal) get batched
   * by Boltz on the server side and cannot be MuSig2 co-signed. Skipping
   * the coop attempt for those amounts avoids a wasted API roundtrip and
   * the retry storm that follows.
   *
   * Defaults to true on any failure so we never silently downgrade swaps
   * that actually support cooperative signing.
   */
  private async shouldTryCoopForSwap(order: DbSwapOrder): Promise<boolean> {
    try {
      const pair = await getLnSwapClient(LnSwapKind.SUBMARINE).getPairInfo();
      if (!pair) return true;
      // The lockup, which is what the provider received and what its limits
      // are quoted against. settleAmount is the invoice amount and sits below
      // the lockup by exactly the fees, so a swap at the provider's minimum
      // read as batched and never got its signature.
      const amountStr = order.depositAmount ?? order.settleAmount;
      const amount = amountStr ? parseInt(amountStr, 10) : NaN;
      if (Number.isNaN(amount)) {
        logger.warn(LOG_TAG, `Unparsable amount for ${order.orderId}, defaulting to coop`);
        return true;
      }
      return shouldTryCoopSubmarineSwap({ amount, limits: pair.limits });
    } catch (error) {
      logger.warn(LOG_TAG, 'Failed to fetch submarine limits, defaulting to coop', error);
      return true;
    }
  }

  // ============================================
  // QUOTE
  // ============================================

  async getQuote(params: GetQuoteParams): Promise<SwapQuote> {
    const { sendAsset, receiveAsset, sendAmount } = params;

    // Determine swap direction
    const isSubmarineSwap = sendAsset.isLBTC() && receiveAsset.isLightning();
    const isReverseSwap = sendAsset.isLightning() && receiveAsset.isLBTC();

    if (!isSubmarineSwap && !isReverseSwap) {
      throw new SwapProviderError({
        code: SwapProviderErrorCode.PAIR_NOT_SUPPORTED,
        message: `Boltz does not support ${sendAsset.ticker} → ${receiveAsset.ticker}`,
      });
    }

    const kind = isSubmarineSwap ? LnSwapKind.SUBMARINE : LnSwapKind.REVERSE;
    // The host comes from the setup config; a startup that missed it asks again here.
    await featureFlagsService.ensureRemoteSetup();
    const pairInfo = await getLnSwapClient(kind).getPairInfo();
    if (!pairInfo) {
      throw new SwapProviderError({
        code: SwapProviderErrorCode.SERVICE_UNAVAILABLE,
        message: 'Failed to get Boltz pair info',
      });
    }

    // Backstop: guarantee no out-of-limits submarine/reverse swap is created —
    // covers non-UI callers (plugins) that bypass the address/amount-page check,
    // and enforces the fixed app ceiling on top of Boltz's live limits either
    // way. isSubmarineSwap/isReverseSwap is exhaustive here (the
    // PAIR_NOT_SUPPORTED throw above already ruled out every other combination).
    const check = isSubmarineSwap
      ? checkLightningSendAmount(sendAmount, pairInfo.limits)
      : checkLightningReceiveAmount(sendAmount, pairInfo.limits);
    if (!check.ok) {
      const aboveMax = check.reason === 'aboveMax';
      throw new SwapProviderError({
        code: aboveMax ? SwapProviderErrorCode.ABOVE_MAXIMUM : SwapProviderErrorCode.BELOW_MINIMUM,
        // Plain fallback only; the localized text is built from the structured
        // code + minAmount/maxAmount + asset by useErrorMessage.
        message: aboveMax
          ? 'Amount is above the Lightning maximum.'
          : 'Amount is below the Lightning minimum.',
        asset: sendAsset,
        minAmount: check.limits.minSats,
        maxAmount: check.limits.maxSats,
      });
    }

    // Fees from the live pair info (percent→fraction, direction-correct miner
    // fee), falling back to constants when the API omits a value. Shared with
    // useLnSwapLimits so the executed quote matches the displayed one.
    const fees = deriveLnSwapFees(pairInfo.fees, kind);
    const { serviceFee, networkFee, receiveAmount } = computeLnSwapAmounts(sendAmount, fees, kind);

    const quote: SwapQuote = {
      id: `boltz_quote_${Date.now()}`,
      type: SwapType.LIGHTNING_SWAP,
      sendAsset,
      receiveAsset,
      sendAmount,
      receiveAmount,
      exchangeRate: 1.0,
      networkFee,
      serviceFee,
      // check.limits is direction-correct (submarine OR reverse) and already
      // has the fixed app ceiling applied, so the quote's min/max never drift
      // above it even if a future caller starts reading these fields.
      minAmount: check.limits.minSats,
      maxAmount: check.limits.maxSats,
      expiresAt: Date.now() + 600000, // 10 minutes
      providerData: {
        isSubmarineSwap,
        percentageFee: fees.percentageFee,
        pairFees: pairInfo.fees,
      } satisfies LnSwapQuoteProviderData,
    };

    return quote;
  }

  async estimateSubmarineLockupFee(lockupAmount: number): Promise<number> {
    return (await this.estimateSubmarinePayment(lockupAmount)).lockupTxFee;
  }

  async estimateSubmarinePayment(
    lockupAmount: number,
    retry?: { invoice: string; swapId: string },
  ): Promise<LnSubmarineLockup> {
    const network = this._liquidNetwork;
    if (!network) throw new GdkError(NETWORK_NOT_INITIALIZED);
    return withFeeEstimateTimeout(
      (async () => {
        let address: string;
        if (retry) {
          const stored = await this.getRetryableSubmarineSwap(retry.swapId, retry.invoice);
          address = stored.depositAddress;
          lockupAmount = Number(stored.depositAmount);
        } else {
          address = lockupDryRunAddress(lwkService.getNetworkType());
        }
        const tx = await this.createLockupTransaction(network, address, lockupAmount);
        return { lockupAmount, lockupTxFee: tx.fee };
      })(),
    );
  }

  private async getRetryableSubmarineSwap(swapId: string, invoice: string): Promise<DbSwapOrder> {
    const stored = await swapOrderStorage.getByOrderId(swapId);
    if (
      !stored ||
      stored.walletId !== this.getWalletId() ||
      stored.invoice !== invoice ||
      stored.serviceType !== ServiceType.BOLTZ ||
      getLnSwapKind(stored) !== LnSwapKind.SUBMARINE ||
      (stored.status !== SwapOrderStatus.WAITING && stored.status !== SwapOrderStatus.ABANDONED) ||
      stored.onchainTxHash ||
      stored.claimTxHash ||
      stored.refundTxHash ||
      stored.payoutTxHash ||
      !stored.depositAddress ||
      !Number.isSafeInteger(Number(stored.depositAmount)) ||
      Number(stored.depositAmount) <= 0
    )
      throw new Error('The saved Lightning payment cannot be safely retried');
    return stored;
  }

  private createLockupTransaction(
    network: NetworkService,
    address: string,
    amount: number,
  ): Promise<GdkCreateTransactionResult> {
    // asset_id is required on Liquid so GDK selects L-BTC UTXOs.
    return network.createTransaction({
      addressees: [{ address, satoshi: amount, asset_id: AssetLiquidId.LBTC }],
    });
  }

  // ============================================
  // SWAP TRANSACTION LOOKUP
  // ============================================

  // ============================================
  // SWAP EXECUTION
  // ============================================

  async executeSwap(order: SwapOrder): Promise<SwapOrder> {
    const { quote } = order;
    const isSubmarineSwap = quote.sendAsset.isLBTC();

    if (isSubmarineSwap) {
      return this.executeSubmarineSwap(order);
    }
    return this.executeReverseSwap(order);
  }

  // Creation reserves the invoice before funding; retry a saved unfunded swap instead of creating another.
  private async executeSubmarineSwap(order: SwapOrder): Promise<SwapOrder> {
    let paymentDispatched = false;
    let retrySwapId: string | undefined;
    let creationAttempted = false;
    try {
      if (!this._liquidNetwork) {
        throw new GdkError(NETWORK_NOT_INITIALIZED);
      }

      const { quote } = order;
      const walletId = this.getWalletId();

      const submarineData = order.quote.providerData as LnSubmarineExecutionData | undefined;
      const invoice = submarineData?.invoice;
      if (!invoice) {
        throw new Error('Lightning invoice is required for submarine swap');
      }
      const maxLockupAmount = maxSubmarineLockupAmount(
        invoiceAmountMsats(invoice),
        submarineData?.approvedFees ?? quotedLnSwapFees(quote),
      );
      const verifyLockupAmount = (lockupAmount: number) => {
        if (!isSubmarineLockupApproved(lockupAmount, maxLockupAmount)) {
          throw new SwapProviderError({
            code: SwapProviderErrorCode.SWAP_VERIFICATION_FAILED,
            message: `Lockup of ${lockupAmount} sats exceeds the approved ${maxLockupAmount ?? 0}`,
          });
        }
      };
      // Optional: original LNURL source the user typed
      const lnurlSource = submarineData?.lnurlSource;
      // Optional: LUD-09 successAction URL returned by the provider
      const receiptUrl = submarineData?.receiptUrl;

      logger.log(LOG_TAG, 'Starting submarine swap execution with UniFFI...');

      let swap: { id: string; outAmount: number; scriptAddress: string };
      let boltzUrl: string;
      if (submarineData?.retrySwapId) {
        let stored: DbSwapOrder;
        try {
          stored = await this.getRetryableSubmarineSwap(submarineData.retrySwapId, invoice);
        } catch (error) {
          paymentDispatched = true;
          throw error;
        }
        retrySwapId = stored.orderId;
        boltzUrl = this.hostForOrder(stored);
        const status = await getLnSwapClientForHost(LnSwapKind.SUBMARINE, boltzUrl).getSwapStatus(
          stored.orderId,
        );
        if (
          ![LnSwapStatus.CREATED, LnSwapStatus.INVOICE_SET].includes(status.status) ||
          status.transaction
        ) {
          paymentDispatched = true;
          throw new Error('The saved Lightning swap is no longer unfunded');
        }
        await this.ensureSwapInNative(stored.orderId);
        const native = await lnSwapNativeService.getSwapInfo(stored.orderId);
        if (
          native.id !== stored.orderId ||
          native.invoice !== invoice ||
          native.outAmount !== Number(stored.depositAmount) ||
          native.scriptAddress !== stored.depositAddress ||
          native.kind !== 'Submarine'
        ) {
          paymentDispatched = true;
          throw new Error('The restored Lightning payment does not match the saved order');
        }
        verifyLockupAmount(native.outAmount);
        swap = {
          id: stored.orderId,
          outAmount: native.outAmount,
          scriptAddress: native.scriptAddress,
        };
      } else {
        const { mnemonic, index } = await this.getSwapKeyMaterial(walletId);
        const { network, electrumUrl } = this.getChainConfig();
        await featureFlagsService.ensureRemoteSetup();
        boltzUrl = requireLnSwapApiUrl(LnSwapKind.SUBMARINE);

        creationAttempted = true;
        const created = await this.createAtProvider(LnSwapKind.SUBMARINE, () =>
          lnSwapNativeService.createSubmarineSwap(
            mnemonic,
            null, // passphrase
            index,
            invoice,
            network,
            electrumUrl,
            boltzUrl,
            getLnSwapReferralId(),
          ),
        );
        verifyLockupAmount(created.outAmount);
        swap = created;
        logger.log(LOG_TAG, `Submarine swap created via UniFFI: ${swap.id}`);

        const swapData = JSON.parse(created.json);

        // Persisted so the swap can be restored into the native module after a restart.
        if (swapData.keys) {
          await lnSwapKeyStorage.saveKeypair(swap.id, LnSwapKind.SUBMARINE, {
            publicKey: swapData.keys.public_key || swapData.keys.publicKey,
            secretKey: swapData.keys.secret_key || swapData.keys.secretKey,
          });
          logger.log(LOG_TAG, `Saved keypair for submarine swap ${swap.id}`);
        }
        if (swapData.preimage) {
          await lnSwapKeyStorage.savePreimage(swap.id, LnSwapKind.SUBMARINE, {
            value: swapData.preimage.value,
            sha256: swapData.preimage.sha256,
            hash160: swapData.preimage.hash160,
          });
          logger.log(LOG_TAG, `Saved preimage for submarine swap ${swap.id}`);
        }

        const refundAddr = await this._liquidNetwork.getReceiveAddress();
        if (!refundAddr?.address) {
          throw new Error('Failed to get refund address');
        }

        // Saved before the lockup is broadcast: a crash mid-send leaves a refundable row.
        await swapOrderStorage.save({
          orderId: swap.id,
          walletId,
          fromAsset: quote.sendAsset.id,
          toAsset: quote.receiveAsset.id,
          depositAddress: swap.scriptAddress,
          settleAddress: invoice, // Lightning invoice is the "settle address"
          depositAmount: swap.outAmount.toString(),
          settleAmount: quote.receiveAmount.toString(),
          serviceFeeType: ServiceFeeType.PERCENTAGE,
          serviceFeeValue: (LN_SWAP_FEE_CONSTANTS.SUBMARINE_PERCENT_FEE * 100).toString(),
          status: SwapOrderStatus.ABANDONED,
          serviceType: ServiceType.BOLTZ,
          swapType: SwapType.LIGHTNING_SWAP,
          orderType: OrderType.FIXED,
          refundAddress: refundAddr.address,
          invoice,
          lnurlSource,
          receiptUrl,
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24h expiry
          // Lightning-swap fields for swap reconstruction
          lnSwapKeyIndex: swapData.key_index,
          boltzSwapScript: JSON.stringify(swapData.swap_script),
          htlcLocktime: swapData.swap_script.locktime,
          lnApiUrl: boltzUrl,
          lnProviderName: getLnProviderName(LnSwapKind.SUBMARINE),
        });

        retrySwapId = swap.id;
      }

      const txDetails = await this.createLockupTransaction(
        this._liquidNetwork,
        swap.scriptAddress,
        swap.outAmount,
      );

      logger.log(LOG_TAG, `L-BTC tx created: vsize=${txDetails.transaction_vsize}`);

      const maxTotal = submarineData?.maxTotal;
      if (
        maxTotal !== undefined &&
        (!Number.isSafeInteger(maxTotal) ||
          !Number.isSafeInteger(swap.outAmount) ||
          swap.outAmount <= 0 ||
          !Number.isSafeInteger(txDetails.fee) ||
          txDetails.fee < 0 ||
          !Number.isSafeInteger(swap.outAmount + txDetails.fee) ||
          swap.outAmount + txDetails.fee > maxTotal)
      ) {
        throw new SwapProviderError({
          code: SwapProviderErrorCode.SWAP_ORDER_MISMATCH,
          message: 'Lockup total exceeds the confirmed payment limit or cannot be verified.',
        });
      }

      const signedTx = await this._liquidNetwork.signTransaction(txDetails, true);
      // Persist uncertainty before handing funds to the network, including a lost broadcast response.
      await swapOrderStorage.updateStatus(swap.id, SwapOrderStatus.PROCESSING);
      paymentDispatched = true;
      const broadcastResult = await this._liquidNetwork.sendTransaction(signedTx, {
        kind: 'send',
        assetId: AssetId.LBTC,
        amount: swap.outAmount,
        feeAmount: txDetails.fee,
        createdTx: txDetails,
      });

      const txHash = broadcastResult?.txhash || broadcastResult?.txid;
      logger.log(LOG_TAG, `L-BTC tx broadcast: ${txHash}`);

      await swapOrderStorage.updateStatus(swap.id, SwapOrderStatus.PROCESSING, {
        onchainTxHash: txHash,
      });

      this.startStatusPolling(swap.id, LnSwapKind.SUBMARINE, new Date(), boltzUrl);

      return {
        ...order,
        status: SwapFlowState.EXECUTING,
        txHash,
        serviceOrderId: swap.id,
        depositAddress: swap.scriptAddress,
        settleAddress: invoice,
        providerData: {
          lockupAmount: swap.outAmount,
          lockupTxFee: txDetails.fee,
        } satisfies LnSubmarineLockup,
        updatedAt: Date.now(),
      };
    } catch (error) {
      if (retrySwapId && !paymentDispatched) {
        await swapOrderStorage.updateStatus(retrySwapId, SwapOrderStatus.ABANDONED);
        this.stopTracking([retrySwapId]);
      }
      const message = errorMessage(error);
      logger.error(LOG_TAG, 'Submarine swap failed:', message);
      return {
        ...order,
        status: SwapFlowState.FAILED,
        paymentDispatched,
        serviceOrderId: !paymentDispatched ? retrySwapId : undefined,
        paymentNeedsNewInvoice: creationAttempted && !retrySwapId && !paymentDispatched,
        errorMessage: message,
        // Only an error that localizes itself reaches the user as a headline;
        // raw text - the native layer's debug rendering, say - stays in the
        // log and under Details.
        error: isLocalizableError(error) ? error : undefined,
        updatedAt: Date.now(),
      };
    }
  }

  /**
   * Execute a reverse submarine swap (Lightning → L-BTC)
   *
   * Flow:
   * 1. Use UniFFI module to create swap (handles key derivation and preimage internally)
   * 2. Get Liquid receive address
   * 3. Save swap JSON for restoration if app restarts
   * 4. User pays the invoice externally
   * 5. Boltz locks L-BTC in HTLC
   * 6. We claim the L-BTC using the preimage (via UniFFI)
   * 7. Track status until completion or failure
   */
  private async executeReverseSwap(order: SwapOrder): Promise<SwapOrder> {
    if (!this._liquidNetwork) {
      throw new GdkError(NETWORK_NOT_INITIALIZED);
    }

    const { quote } = order;
    const walletId = this.getWalletId();

    try {
      logger.log(LOG_TAG, 'Starting reverse submarine swap execution with UniFFI...');

      const { mnemonic, index } = await this.getSwapKeyMaterial(walletId);
      const { network, electrumUrl } = this.getChainConfig();
      await featureFlagsService.ensureRemoteSetup();
      const boltzUrl = requireLnSwapApiUrl(LnSwapKind.REVERSE);

      const claimAddr = await this._liquidNetwork.getReceiveAddress();
      if (!claimAddr?.address) {
        throw new Error('Failed to get claim address');
      }

      logger.log(LOG_TAG, 'Creating reverse swap with params:', {
        outAmount: quote.sendAmount,
        network,
        electrumUrl,
        boltzUrl,
      });
      const swap = await this.createAtProvider(LnSwapKind.REVERSE, () =>
        lnSwapNativeService.createReverseSwap(
          mnemonic,
          null, // passphrase
          index,
          quote.sendAmount, // outAmount - the Lightning invoice amount
          claimAddr.address, // outAddress - where to receive L-BTC
          network,
          electrumUrl,
          boltzUrl,
          null, // description
          getLnSwapReferralId(),
        ),
      );
      logger.log(LOG_TAG, `Reverse swap created via UniFFI: ${swap.id}`);

      const swapData = JSON.parse(swap.json);

      const quoteData = quote.providerData as LnSwapQuoteProviderData | undefined;
      const minLockup = minReverseLockupAmount(quote.sendAmount, quoteData?.pairFees);
      const lockupAmount: unknown = swapData.onchain_amount;
      if (
        typeof lockupAmount !== 'number' ||
        !Number.isFinite(lockupAmount) ||
        lockupAmount < minLockup
      ) {
        await lnSwapNativeService.disposeSwap(swap.id).catch(() => undefined);
        throw new SwapProviderError({
          code: SwapProviderErrorCode.SWAP_ORDER_MISMATCH,
          message: `Provider promised a lockup of ${String(lockupAmount)}, below ${minLockup}`,
        });
      }

      // Persisted so the swap can be restored into the native module after a restart.
      if (swapData.keys) {
        await lnSwapKeyStorage.saveKeypair(swap.id, LnSwapKind.REVERSE, {
          publicKey: swapData.keys.public_key || swapData.keys.publicKey,
          secretKey: swapData.keys.secret_key || swapData.keys.secretKey,
        });
        logger.log(LOG_TAG, `Saved keypair for reverse swap ${swap.id}`);
      }
      // For reverse swaps, preimage is also available directly from result
      if (swap.preimage) {
        await lnSwapKeyStorage.savePreimage(swap.id, LnSwapKind.REVERSE, {
          value: swap.preimage.value,
          sha256: swap.preimage.sha256,
          hash160: swap.preimage.hash160,
        });
        logger.log(LOG_TAG, `Saved preimage for reverse swap ${swap.id}`);
      }

      await swapOrderStorage.save({
        orderId: swap.id,
        walletId,
        fromAsset: quote.sendAsset.id,
        toAsset: quote.receiveAsset.id,
        depositAddress: swap.invoice, // Lightning invoice is the "deposit address"
        settleAddress: claimAddr.address,
        depositAmount: quote.sendAmount.toString(),
        settleAmount: quote.receiveAmount.toString(),
        serviceFeeType: ServiceFeeType.PERCENTAGE,
        serviceFeeValue: (LN_SWAP_FEE_CONSTANTS.REVERSE_PERCENT_FEE * 100).toString(),
        status: SwapOrderStatus.WAITING,
        serviceType: ServiceType.BOLTZ,
        swapType: SwapType.LIGHTNING_SWAP,
        orderType: OrderType.FIXED,
        invoice: swap.invoice,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24h expiry
        // Lightning-swap fields for swap reconstruction
        lnSwapKeyIndex: swapData.key_index,
        boltzSwapScript: JSON.stringify(swapData.swap_script),
        lnLockupAmount: lockupAmount,
        htlcLocktime: swapData.swap_script.locktime,
        lnApiUrl: boltzUrl,
        lnProviderName: getLnProviderName(LnSwapKind.REVERSE),
      });

      this.startStatusPolling(swap.id, LnSwapKind.REVERSE, new Date(), boltzUrl);

      return {
        ...order,
        status: SwapFlowState.EXECUTING,
        serviceOrderId: swap.id,
        depositAddress: swap.invoice, // Invoice to pay
        settleAddress: claimAddr.address,
        providerData: { lockupAmount } satisfies LnReverseLockup,
        updatedAt: Date.now(),
      };
    } catch (error) {
      const message = errorMessage(error);
      logger.error(LOG_TAG, 'Reverse swap failed:', message);
      return {
        ...order,
        status: SwapFlowState.FAILED,
        errorMessage: message,
        error: isLocalizableError(error) ? error : undefined,
        updatedAt: Date.now(),
      };
    }
  }

  // ============================================
  // STATUS HANDLING
  // ============================================

  /**
   * Handle status update from WebSocket or polling
   */
  private async handleStatusUpdate(
    swapId: string,
    statusResponse: LnSwapStatusResponse,
  ): Promise<void> {
    const boltzStatus = statusResponse.status;

    // Short-circuit when the order has already reached a terminal state.
    // Prevents status regression (e.g. COMPLETED → PROCESSING) when polling
    // re-delivers an older Boltz status after an early claim/refund at TX_MEMPOOL.
    const existingOrder = await swapOrderStorage.getOrder(swapId);
    if (existingOrder?.status === SwapOrderStatus.ABANDONED) {
      this.stopTracking([swapId]);
      return;
    }

    // Resolve swap kind from active polling map, falling back to DB lookup.
    // WS events and resumed polling may arrive without an active polling entry.
    const swapKind =
      this.activePolling.get(swapId)?.kind ??
      (existingOrder ? getLnSwapKind(existingOrder) : undefined);

    // The provider settles once it has the preimage, which the cooperative claim hands over
    // before the claim is broadcast, so its word never completes a reverse swap: only a
    // confirmed claim on chain does.
    const mappedStatus = this.mapLnSwapStatus(boltzStatus);
    const providerSettled =
      swapKind === LnSwapKind.REVERSE && mappedStatus === SwapOrderStatus.COMPLETED;
    const dbStatus = providerSettled ? SwapOrderStatus.EXCHANGING : mappedStatus;
    // From the broadcast on the chain decides the order's status, whatever the provider says.
    const claimBroadcast =
      swapKind === LnSwapKind.REVERSE && existingOrder?.status === SwapOrderStatus.CLAIMING;

    logger.log(LOG_TAG, `Status update for ${swapId}: ${boltzStatus} -> ${dbStatus}`);

    // A poll answered before the payment arriving after the socket reported it
    // would move the row back to WAITING and the receive screen back to the QR.
    const regressesToWaiting =
      dbStatus === SwapOrderStatus.WAITING &&
      (existingOrder?.status === SwapOrderStatus.PROCESSING ||
        existingOrder?.status === SwapOrderStatus.EXCHANGING ||
        existingOrder?.status === SwapOrderStatus.EXPIRED);
    if (regressesToWaiting) {
      logger.log(LOG_TAG, `Ignoring stale ${boltzStatus} for ${swapId}`);
      return;
    }

    // A reverse order ends FAILED when the provider failed its lockup or the wallet rejected it
    // before revealing the preimage; either way there is nothing to claim. A submarine one may
    // still need its refund, unless its saved secrets cannot sign one.
    const secretsMismatched = !!existingOrder && hasMismatchedSwapSecrets(existingOrder);
    const settledStatuses =
      swapKind === LnSwapKind.REVERSE
        ? [SwapOrderStatus.COMPLETED, SwapOrderStatus.REFUNDED, SwapOrderStatus.FAILED]
        : [SwapOrderStatus.COMPLETED, SwapOrderStatus.REFUNDED];
    if (
      existingOrder &&
      (settledStatuses.includes(existingOrder.status as SwapOrderStatus) || secretsMismatched)
    ) {
      // The mismatch may lie in the stored script rather than the keys, so a manual recovery
      // still needs them.
      await this.retireSettledSwap(swapId, secretsMismatched ? undefined : swapKind);
      return;
    }

    // Update database
    const updates: {
      refundTxHash?: string;
      errorMessage?: string;
    } = {};

    // A settled status carries the lockup, never the claim.
    if (statusResponse.transaction?.id && boltzStatus === LnSwapStatus.TX_REFUNDED) {
      updates.refundTxHash = statusResponse.transaction.id;
    }

    // A provider text equal to one of our markers would stop this swap's settlement.
    const ownMarkers: string[] = Object.values(SwapOrderErrorMessage);
    if (statusResponse.failureReason && !ownMarkers.includes(statusResponse.failureReason)) {
      updates.errorMessage = statusResponse.failureReason;
    }

    // Keyed on the provider's status: the chain check writes EXPIRED itself, so a stored status
    // can flip on every fetch under one unchanged provider status.
    const entry = this.activePolling.get(swapId);
    if (entry) {
      if (entry.lastStatus !== undefined && entry.lastStatus !== boltzStatus) {
        this.restartPollSeries(swapId);
      }
      entry.lastStatus = boltzStatus;
    }

    if (!claimBroadcast) {
      // The socket and the poller run this concurrently: an older status read before the other
      // run settled the order or broadcast its claim must not write over it.
      const written = await swapOrderStorage.updateStatus(swapId, dbStatus, updates, {
        unlessStatusIn: [...settledStatuses, SwapOrderStatus.ABANDONED, SwapOrderStatus.CLAIMING],
      });
      if (!written) {
        logger.log(LOG_TAG, `Ignoring ${boltzStatus} for ${swapId}: already settled`);
        return;
      }
    }

    // Run claim/refund/coop-close BEFORE the isFinal check so that
    // actions are attempted even when the status is terminal (e.g. a
    // refund-needed status that is also final). If the action fails,
    // we skip the final cleanup so the next poll tick can retry.
    //
    // NOTE: The attempt* methods swallow errors internally (they do
    // cooperative-then-non-cooperative retries). We verify success by
    // checking the DB status after the action completes rather than
    // relying on thrown exceptions.
    let actionNeeded = false;

    // Reverse swaps: we claim the L-BTC once the provider has locked it up, and keep checking
    // a broadcast claim until it confirms.
    if (
      (LnSwapStatusHelper.needsClaim(boltzStatus) || providerSettled || claimBroadcast) &&
      swapKind === LnSwapKind.REVERSE
    ) {
      actionNeeded = true;
      await this.runOnce(this.claimInFlight, swapId, () => this.attemptClaim(swapId));
    }

    // Either status can arrive first, and both are accepted so a retry after a
    // partial attempt still works.
    if (
      (boltzStatus === LnSwapStatus.INVOICE_PAID ||
        boltzStatus === LnSwapStatus.TX_CLAIM_PENDING) &&
      swapKind === LnSwapKind.SUBMARINE
    ) {
      actionNeeded = true;
      await this.attemptSubmarineCoopClose(swapId);
    }

    // Submarine swaps: refund our locked L-BTC on failure/expiry. Guarded at
    // the call site, not inside attemptRefund, because the non-cooperative
    // retry re-enters it.
    if (LnSwapStatusHelper.needsRefund(boltzStatus) && swapKind === LnSwapKind.SUBMARINE) {
      // invoice.failedToPay and transaction.lockupFailed come only after the provider saw a
      // lockup, so only an expiry can mean nothing was sent.
      if (boltzStatus === LnSwapStatus.SWAP_EXPIRED && (await this.abandonIfNeverFunded(swapId))) {
        return;
      }
      actionNeeded = true;
      await this.runOnce(this.refundInFlight, swapId, () => this.attemptRefund(swapId));
    }

    // Verify the action actually succeeded by checking DB status.
    // If a claim/refund was needed but the DB still shows a non-terminal
    // status, keep polling so the next tick can retry.
    let actionSucceeded = !actionNeeded;
    if (actionNeeded) {
      try {
        const postOrder = await swapOrderStorage.getOrder(swapId);
        actionSucceeded = postOrder
          ? postOrder.status === SwapOrderStatus.COMPLETED ||
            postOrder.status === SwapOrderStatus.REFUNDED
          : false;
      } catch {
        actionSucceeded = false;
      }
    }

    // Stop polling and clean up only when the status is truly final AND
    // any required action succeeded (or no action was needed).
    if (LnSwapStatusHelper.isFinal(boltzStatus) && actionSucceeded) {
      await this.retireSettledSwap(swapId, swapKind);
    }
  }

  /** Stops watching a settled swap; `keysKind` also deletes its keys. */
  private async retireSettledSwap(swapId: string, keysKind: LnSwapKind | undefined): Promise<void> {
    this.stopPolling(swapId);
    this.ws.unsubscribe(swapId);
    if (keysKind !== undefined) {
      await lnSwapKeyStorage.deleteKeys(swapId, keysKind);
    }
    try {
      await lnSwapNativeService.disposeSwap(swapId);
    } catch (error) {
      // The order is settled either way; a failed dispose only leaves the swap in native memory.
      logger.warn(LOG_TAG, `Could not dispose swap ${swapId}:`, error);
    }
  }

  /**
   * Map Boltz status to SwapOrderStatus
   */
  private mapLnSwapStatus(boltzStatus: LnSwapStatus): SwapOrderStatus {
    switch (boltzStatus) {
      case LnSwapStatus.CREATED:
      case LnSwapStatus.INVOICE_SET:
        return SwapOrderStatus.WAITING;

      case LnSwapStatus.INVOICE_PENDING:
      case LnSwapStatus.TX_MEMPOOL:
      case LnSwapStatus.SUBMARINE_BROADCASTED:
        return SwapOrderStatus.PROCESSING;

      case LnSwapStatus.TX_CONFIRMED:
      case LnSwapStatus.INVOICE_PAID:
      case LnSwapStatus.TX_CLAIM_PENDING:
        return SwapOrderStatus.EXCHANGING;

      case LnSwapStatus.INVOICE_SETTLED:
      case LnSwapStatus.TX_CLAIMED:
        return SwapOrderStatus.COMPLETED;

      case LnSwapStatus.INVOICE_FAILED:
      case LnSwapStatus.TX_LOCKUP_FAILED:
      case LnSwapStatus.TX_FAILED:
        return SwapOrderStatus.FAILED;

      case LnSwapStatus.TX_REFUNDED:
      case LnSwapStatus.SWAP_REFUNDED:
        return SwapOrderStatus.REFUNDED;

      case LnSwapStatus.INVOICE_EXPIRED:
      case LnSwapStatus.SWAP_EXPIRED:
        return SwapOrderStatus.EXPIRED;

      default:
        return SwapOrderStatus.PROCESSING;
    }
  }

  /**
   * Ensure swap is loaded in native UniFFI module memory
   *
   * If the app restarts between swap creation and claim/refund, the swap
   * won't be in memory. This method restores it from database + secure storage.
   */
  private async ensureSwapInNative(swapId: string): Promise<void> {
    try {
      // Try to get swap info - if it fails, swap is not in memory
      await lnSwapNativeService.getSwapInfo(swapId);
      logger.log(LOG_TAG, `Swap ${swapId} already in native memory`);
    } catch {
      // Swap not in memory - reconstruct from DB + secure storage
      logger.log(LOG_TAG, `Swap ${swapId} not in memory, restoring...`);

      const swapJson = await this.reconstructSwapJson(swapId);
      const restored = await lnSwapNativeService.restoreSwap(swapJson);
      logger.log(LOG_TAG, `Restored swap ${swapId} (${restored.kind})`);
    }
  }

  /**
   * Reconstruct UniFFI-compatible swap JSON from stored data
   *
   * Data sources:
   * - Database: orderId, invoice, amounts, lnSwapKeyIndex, boltzSwapScript
   * - Secure Storage: keypair, preimage
   * - Config: network, electrum_url, boltz_url, referral_id
   */
  private async reconstructSwapJson(swapId: string): Promise<string> {
    // 1. Get order from database
    const order = await swapOrderStorage.getOrder(swapId);
    if (!order) {
      throw new Error(`Order ${swapId} not found in database`);
    }

    // 2. Determine swap kind from stored data
    const kind = getLnSwapKind(order);
    const isReverse = kind === LnSwapKind.REVERSE;

    // 3. Get keypair from secure storage
    const keypair = await lnSwapKeyStorage.getKeypair(swapId, kind);
    if (!keypair) {
      throw new Error(`Keypair not found for swap ${swapId}`);
    }

    // 4. Get preimage from secure storage
    const preimage = await lnSwapKeyStorage.getPreimage(swapId, kind);
    if (!preimage) {
      throw new Error(`Preimage not found for swap ${swapId}`);
    }

    // 5. Get swap script from database
    if (!order.boltzSwapScript) {
      throw new Error(`Swap script not found for swap ${swapId}`);
    }
    const swapScript = JSON.parse(order.boltzSwapScript);
    verifyLnSwapSecrets(kind, swapScript, keypair, preimage);

    const { network, electrumUrl } = this.getChainConfig();
    const swapHost = this.hostForOrder(order);

    // 7. Build the UniFFI-compatible JSON structure
    const swapData = {
      id: swapId,
      kind: isReverse ? 'Reverse' : 'Submarine',
      network,
      keys: {
        secret_key: keypair.secretKey,
        public_key: keypair.publicKey,
      },
      key_index: order.lnSwapKeyIndex || 0,
      preimage: {
        value: preimage.value,
        sha256: preimage.sha256,
        hash160: preimage.hash160,
      },
      swap_script: swapScript,
      invoice: order.invoice || '',
      out_amount: parseInt(order.depositAmount || '0', 10),
      onchain_amount: isReverse ? order.lnLockupAmount ?? legacyReverseLockupFloor(order) : null,
      script_address: swapScript.funding_addrs || order.depositAddress,
      blinding_key: swapScript.blinding_key,
      electrum_url: electrumUrl,
      boltz_url: swapHost,
      referral_id: getLnSwapReferralId(),
    };

    logger.log(LOG_TAG, `Reconstructed swap JSON for ${swapId}`);
    return JSON.stringify(swapData);
  }

  /**
   * Attempt to claim L-BTC for a reverse swap
   *
   * Uses native boltz-rust UniFFI module for MuSig2 cooperative claim.
   * If cooperative claim fails, falls back to non-cooperative (script path).
   *
   * The order is COMPLETED only once the chain shows the lockup spent by a confirmed claim.
   * Until then every pass comes back here: an unconfirmed claim is left alone, and one the
   * chain no longer shows is sent again.
   */
  private async attemptClaim(swapId: string, tryCooperative: boolean = true): Promise<boolean> {
    if (!this._liquidNetwork) {
      logger.error(LOG_TAG, 'Cannot claim - Liquid network not initialized');
      return false;
    }

    try {
      logger.log(LOG_TAG, `Starting claim for ${swapId} (cooperative: ${tryCooperative})`);

      const order = await swapOrderStorage.getOrder(swapId);
      if (!order) {
        logger.error(LOG_TAG, `Order ${swapId} not found in database`);
        return false;
      }

      if (order.status === SwapOrderStatus.COMPLETED) {
        return true;
      }

      if (tryCooperative && (await this.recordSpentLockup(swapId, order))) {
        return true;
      }

      // Ensure swap is in native memory (restore if needed)
      await this.ensureSwapInNative(swapId);

      return await this.claimWithNative(swapId, order, tryCooperative);
    } catch (error) {
      if (error instanceof LnSwapLockupNotFoundError) {
        logger.warn(LOG_TAG, `No lockup on chain yet for ${swapId}, waiting for the next status`);
        return false;
      }

      logger.error(LOG_TAG, `Claim failed for ${swapId}:`, errorMessage(error));

      if (error instanceof LnSwapSecretsMismatchError) {
        await this.failWithMismatchedSecrets(swapId);
        return false;
      }

      if (error instanceof LnSwapLockupRejectedError) {
        await swapOrderStorage.updateStatus(swapId, SwapOrderStatus.FAILED, {
          errorMessage: errorMessage(error),
        });
        return false;
      }

      // A claim that may already have been broadcast must not be re-signed: the
      // cooperative and non-cooperative claims spend the same output.
      if (error instanceof LnSwapBroadcastError) {
        logger.warn(
          LOG_TAG,
          `Claim broadcast outcome unknown for ${swapId}; the same transaction will be re-sent`,
        );
        return false;
      }

      // Retry non-cooperatively only when the cooperative attempt provably
      // produced no transaction.
      if (tryCooperative && error instanceof LnSwapSignError) {
        logger.log(LOG_TAG, `Retrying ${swapId} with non-cooperative claim`);
        return await this.attemptClaim(swapId, false);
      }
      return false;
    }
  }

  /**
   * Records a reverse lockup that is already spent, so no claim is signed or sent against it: our
   * own claim, confirmed or still in the mempool, or the provider's refund after the timeout.
   * Returns whether the lockup is spent. A chain that cannot be read leaves the claim to decide.
   */
  private async recordSpentLockup(swapId: string, order: DbSwapOrder): Promise<boolean> {
    const script = order.boltzSwapScript ? JSON.parse(order.boltzSwapScript) : {};
    if (!script.funding_addrs || !script.hashlock) {
      logger.warn(LOG_TAG, `No lockup address or hashlock for ${swapId}, skipping chain check`);
      return false;
    }

    let spend: LnSwapLockupSpend;
    try {
      spend = await findLnSwapLockupSpend(
        script.funding_addrs,
        script.hashlock,
        this.getChainConfig().network,
      );
    } catch (error) {
      logger.warn(LOG_TAG, `Could not read the lockup of ${swapId}:`, esploraErrorForLog(error));
      return false;
    }

    switch (spend.kind) {
      case 'unspent':
        return false;
      case 'claimed': {
        // A mempool spend can still be dropped, so only a confirmed one ends the swap.
        const status = spend.confirmed ? SwapOrderStatus.COMPLETED : SwapOrderStatus.CLAIMING;
        if (order.status !== status || order.claimTxHash !== spend.txid) {
          logger.log(LOG_TAG, `Lockup of ${swapId} claimed in ${spend.txid} (${status})`);
          await swapOrderStorage.updateStatus(swapId, status, { claimTxHash: spend.txid });
        }
        return true;
      }
      case 'refunded':
        logger.warn(LOG_TAG, `Lockup of ${swapId} refunded to the provider in ${spend.txid}`);
        // The provider's own report of this refund may never be stored, so the txid is kept here.
        await swapOrderStorage.updateStatus(swapId, SwapOrderStatus.EXPIRED, {
          refundTxHash: spend.txid,
        });
        return true;
    }
  }

  /**
   * Where a claim or refund pays out. A stored address wins; an order without one (an imported
   * swap may carry none) gets a fresh address of the open wallet, only for that wallet's own swap,
   * stored on the order before anything is signed so a retry pays out to the same address.
   */
  private async payoutAddress(
    order: DbSwapOrder,
    field: 'refundAddress' | 'settleAddress',
  ): Promise<string> {
    const stored = order[field];
    if (stored) return stored;
    const requireOpenWallet = (): void => {
      if (order.walletId !== this.getWalletId()) {
        throw new Error(`No ${field} for ${order.orderId}, and its wallet is not the open one`);
      }
    };
    requireOpenWallet();
    const fresh = await this._liquidNetwork?.getReceiveAddress();
    // The open wallet can change while the address is fetched.
    requireOpenWallet();
    if (!fresh?.address) {
      throw new Error(`Failed to get a ${field} for ${order.orderId}`);
    }
    await swapOrderStorage.update(
      field === 'refundAddress'
        ? { orderId: order.orderId, refundAddress: fresh.address }
        : { orderId: order.orderId, settleAddress: fresh.address },
    );
    return fresh.address;
  }

  /**
   * Claim using native UniFFI module
   *
   * The native module handles MuSig2 cooperative signing internally.
   * If cooperative fails, it automatically falls back to non-cooperative.
   */
  private async claimWithNative(
    swapId: string,
    order: DbSwapOrder,
    tryCooperative: boolean,
  ): Promise<boolean> {
    logger.log(LOG_TAG, `Native claim for ${swapId} (cooperative: ${tryCooperative})`);

    const settleAddress = await this.payoutAddress(order, 'settleAddress');

    const minerFeeSats = tryCooperative
      ? LN_SWAP_FEE_CONSTANTS.LIQUID_CLAIM_MINER_FEE_SATS
      : LN_SWAP_FEE_CONSTANTS.LIQUID_CLAIM_MINER_FEE_SATS_NON_COOP;

    // A claim was already handed over and the chain does not show it: the outcome was never
    // learned, or the transaction dropped from the mempool. Re-send those exact bytes: same
    // txid, so the network either accepts it or says it already knows it.
    let txid: string | undefined;
    if (order.claimTxHex) {
      logger.log(LOG_TAG, `Re-broadcasting the claim already signed for ${swapId}`);
      txid = await this.resendClaim(swapId, order.claimTxHex);
      if (!txid) return false;
    } else {
      // Native module handles MuSig2 internally
      const signedTx = await lnSwapNativeService.claimReverseSwap(
        swapId,
        settleAddress,
        minerFeeSats,
        tryCooperative,
      );
      await swapOrderStorage.markClaimBroadcastAttempt(swapId, signedTx);
      txid = await lnSwapNativeService.broadcastViaBoltz(swapId, signedTx);
    }
    logger.log(LOG_TAG, `Claim transaction broadcast: ${txid}`);

    // Not COMPLETED: the provider accepting the transaction does not put it in a block.
    await swapOrderStorage.updateStatus(swapId, SwapOrderStatus.CLAIMING, {
      claimTxHash: txid,
    });
    return true;
  }

  /**
   * Sends a stored claim again, through the provider and through the public explorers: a
   * provider that accepts a transaction and then fails to relay it cannot strand the claim.
   * Returns the txid, or undefined when no claim is on its way: the node refused these bytes
   * for good and they were dropped so the next pass signs a new claim, or the node already has
   * a spend of the lockup and the next chain check records it.
   */
  private async resendClaim(swapId: string, signedTx: string): Promise<string | undefined> {
    const [viaProvider, viaExplorer] = await Promise.allSettled([
      lnSwapNativeService.broadcastViaBoltz(swapId, signedTx),
      broadcastLnSwapTx(signedTx, this.getChainConfig().network),
    ]);

    // The node's own answer outranks the provider's, whose acceptance is what failed before.
    const refusal =
      viaExplorer.status === 'rejected' &&
      viaExplorer.reason instanceof EsploraBroadcastRejectedError
        ? viaExplorer.reason
        : undefined;
    if (refusal) {
      const lockupTaken =
        refusal.isAlreadyInChain || refusal.isAlreadySpent || refusal.isAlreadyInMempool;
      logger.warn(
        LOG_TAG,
        `Node refused the stored claim of ${swapId} (code ${refusal.code ?? 'unknown'})` +
          (lockupTaken
            ? '; a claim or refund already spends the lockup'
            : '; a new claim will be signed'),
      );
      if (!lockupTaken) await swapOrderStorage.discardClaimBroadcast(swapId);
      return undefined;
    }

    if (viaExplorer.status === 'fulfilled') return viaExplorer.value;
    logger.warn(
      LOG_TAG,
      `Explorers unavailable for ${swapId}:`,
      esploraErrorForLog(viaExplorer.reason),
    );
    if (viaProvider.status === 'fulfilled') return viaProvider.value;
    throw viaProvider.reason;
  }

  /**
   * The lockup txid is written only after the broadcast returns, so its absence alone does not
   * prove nothing was sent; the explorer has to show the address empty.
   */
  private async abandonIfNeverFunded(swapId: string): Promise<boolean> {
    const order = await swapOrderStorage.getOrder(swapId);
    if (!order || order.onchainTxHash || order.refundTxHash) return false;
    if (!order.depositAddress) return false;

    try {
      if (await hasLnSwapLockupHistory(order.depositAddress, this.getChainConfig().network)) {
        return false;
      }
    } catch (error) {
      logger.warn(LOG_TAG, `Could not check the lockup of ${swapId}:`, esploraErrorForLog(error));
      return false;
    }

    logger.warn(
      LOG_TAG,
      `Swap ${swapId} ended with nothing sent to its lockup address; closing it`,
    );
    await swapOrderStorage.updateStatus(swapId, SwapOrderStatus.ABANDONED);
    this.stopTracking([swapId]);
    return true;
  }

  /** Runs `fn` unless the same settlement is already running for `id`. */
  private async runOnce(
    inFlight: Set<string>,
    id: string,
    fn: () => Promise<unknown>,
  ): Promise<void> {
    if (inFlight.has(id)) return;
    inFlight.add(id);
    try {
      await fn();
    } finally {
      inFlight.delete(id);
    }
  }

  /**
   * Refund a submarine lockup the provider has forgotten. Without a status the
   * only trigger left is the timelock: once it has passed the script path needs
   * nobody's cooperation.
   */
  private async refundIfTimelockPassed(order: DbSwapOrder): Promise<void> {
    if (getLnSwapKind(order) !== LnSwapKind.SUBMARINE) return;
    if (!this.timelockPassed(order)) return;
    await this.runOnce(this.refundInFlight, order.orderId, () =>
      this.attemptRefund(order.orderId, false),
    );
  }

  /** Whether the lockup's refund leaf is spendable; false while the height is unknown. */
  private timelockPassed(order: DbSwapOrder): boolean {
    const height = this._liquidNetwork?.getCurrentBlockHeight() ?? 0;
    return !!order.htlcLocktime && height > 0 && height >= order.htlcLocktime;
  }

  /**
   * Attempt to refund L-BTC for a failed submarine swap
   *
   * This is called when:
   * - Invoice failed to pay
   * - Invoice expired
   * - Swap expired
   * - Lockup failed
   *
   * Uses native boltz-rust UniFFI module for MuSig2 cooperative refund.
   * If cooperative fails, checks the HTLC timelock against the current Liquid block
   * height before attempting non-cooperative (script path) refund. If the timelock
   * hasn't expired, returns early and lets the next due poll retry.
   */
  private async attemptRefund(swapId: string, tryCooperative: boolean = true): Promise<void> {
    if (!this._liquidNetwork) {
      logger.error(LOG_TAG, 'Cannot refund - Liquid network not initialized');
      return;
    }

    let order: DbSwapOrder | null = null;
    let effectiveTryCooperative = tryCooperative;

    try {
      logger.log(LOG_TAG, `Starting refund for ${swapId} (cooperative: ${tryCooperative})`);

      order = await swapOrderStorage.getOrder(swapId);
      if (!order) {
        logger.error(LOG_TAG, `Order ${swapId} not found in database`);
        return;
      }

      if (order.status === SwapOrderStatus.REFUNDED) {
        return;
      }

      // Batched submarine swaps cannot be cooperatively refunded by the provider;
      // downgrade to non-coop directly to skip a guaranteed-to-fail roundtrip.
      // Only applies on the initial entry — recursive non-coop retries already
      // pass tryCooperative=false.
      if (tryCooperative && !(await this.shouldTryCoopForSwap(order))) {
        logger.log(LOG_TAG, `Skipping cooperative refund for batched amount: ${swapId}`);
        effectiveTryCooperative = false;
      }

      // Experimental: never ask the provider to cosign, so the script path gets
      // exercised. That leaf is timelocked, so until then there is nothing to try.
      if (
        effectiveTryCooperative &&
        (await featureFlagsService.getFlag(FeatureFlagKeys.lnSwapSkipCooperativeRefund, false))
      ) {
        if (!this.timelockPassed(order)) {
          logger.log(
            LOG_TAG,
            `Cooperative refund skipped by flag; waiting for timelock: ${swapId}`,
          );
          return;
        }
        logger.log(LOG_TAG, `Skipping cooperative refund by flag: ${swapId}`);
        effectiveTryCooperative = false;
      }

      // Ensure swap is in native memory (restore if needed)
      await this.ensureSwapInNative(swapId);

      await this.refundWithNative(swapId, order, effectiveTryCooperative);
    } catch (error) {
      const message = errorMessage(error);

      // The refund is on chain; only the bookkeeping failed. The next status
      // tick reconciles it - retrying here would spend the lockup twice.
      if (error instanceof LnSwapPostBroadcastError) {
        logger.warn(LOG_TAG, `Refund ${error.txid} broadcast but not recorded for ${swapId}`);
        return;
      }

      logger.error(LOG_TAG, `Refund failed for ${swapId}:`, message);

      if (error instanceof LnSwapSecretsMismatchError) {
        await this.failWithMismatchedSecrets(swapId);
        return;
      }

      // Never re-sign after a failure that may have reached the network;
      // refundWithNative re-sends the stored bytes on the next tick instead.
      if (error instanceof LnSwapBroadcastError) {
        logger.warn(
          LOG_TAG,
          `Refund broadcast outcome unknown for ${swapId}; the same transaction will be re-sent`,
        );
        return;
      }

      // Only retry as non-coop if the failed attempt was actually cooperative
      // and provably produced no transaction. After a batched-amount downgrade
      // or an explicit non-coop pass there is nothing left to fall back to.
      if (effectiveTryCooperative && error instanceof LnSwapSignError) {
        const locktime = order?.htlcLocktime;
        const currentHeight = this._liquidNetwork.getCurrentBlockHeight();

        if (locktime && currentHeight > 0 && currentHeight < locktime) {
          logger.warn(
            LOG_TAG,
            `Timelock not expired for ${swapId}. Current height: ${currentHeight}, ` +
              `needed: ${locktime} (~${locktime - currentHeight} blocks remaining). ` +
              `Polling will retry.`,
          );
          return;
        }

        logger.log(
          LOG_TAG,
          `Cooperative refund failed for ${swapId}, attempting non-cooperative ` +
            `(height: ${currentHeight}, locktime: ${locktime ?? 'unknown'})`,
        );
        await this.attemptRefund(swapId, false);
      }
    }
  }

  /**
   * Refund using native UniFFI module
   *
   * The native module handles MuSig2 cooperative signing internally.
   * If cooperative fails, it automatically falls back to non-cooperative.
   */
  private async refundWithNative(
    swapId: string,
    order: DbSwapOrder,
    tryCooperative: boolean,
  ): Promise<void> {
    logger.log(LOG_TAG, `Native refund for ${swapId} (cooperative: ${tryCooperative})`);

    const refundAddress = await this.payoutAddress(order, 'refundAddress');

    const minerFeeSats = tryCooperative
      ? LN_SWAP_FEE_CONSTANTS.LIQUID_REFUND_MINER_FEE_SATS
      : LN_SWAP_FEE_CONSTANTS.LIQUID_REFUND_MINER_FEE_SATS_NON_COOP;

    // A previous attempt already handed a transaction over and we never learned
    // the outcome. Re-send those exact bytes: same txid, so the network either
    // accepts it or says it already knows it. Signing again would spend the
    // same lockup outpoint a second time.
    const pending = order.refundTxHex && !order.refundTxHash ? order.refundTxHex : null;

    const signedTx =
      pending ??
      (await lnSwapNativeService.refundSubmarineSwap(
        swapId,
        refundAddress,
        minerFeeSats,
        tryCooperative,
      ));

    if (pending) {
      logger.log(LOG_TAG, `Re-broadcasting the refund already signed for ${swapId}`);
    } else {
      await swapOrderStorage.markRefundBroadcastAttempt(swapId, signedTx);
    }

    const txid = await lnSwapNativeService.broadcastViaBoltz(swapId, signedTx);
    logger.log(LOG_TAG, `Refund transaction broadcast: ${txid}`);

    // Update order status — key cleanup and disposal are handled by
    // handleStatusUpdate's terminal guard or isFinal branch (single owner).
    try {
      await swapOrderStorage.updateStatus(swapId, SwapOrderStatus.REFUNDED, {
        refundTxHash: txid,
      });
    } catch (error) {
      // The money is already back; only the bookkeeping failed. Carry the txid
      // so the caller does not treat this as a refund that has to be retried.
      throw new LnSwapPostBroadcastError(errorMessage(error), txid, { cause: error });
    }
  }

  /**
   * Provide a cooperative MuSig2 partial signature so the provider can claim
   * the locked L-BTC from a submarine swap. A failure is retried on the next
   * status tick; the provider falls back to a non-cooperative claim via the
   * timelock.
   */
  private async attemptSubmarineCoopClose(swapId: string): Promise<void> {
    if (this.submarineCoopCloseDone.has(swapId)) return;

    await this.runOnce(this.submarineCoopCloseInFlight, swapId, async () => {
      try {
        // Batched submarine swaps cannot be cooperatively claimed; the provider
        // drives those to TX_CLAIMED via the script path.
        const order = await swapOrderStorage.getOrder(swapId);
        if (order && !(await this.shouldTryCoopForSwap(order))) {
          logger.log(LOG_TAG, `Skipping submarine coop close for batched amount: ${swapId}`);
          return;
        }

        logger.log(LOG_TAG, `Starting cooperative submarine close for ${swapId}`);
        await this.ensureSwapInNative(swapId);
        await lnSwapNativeService.coopCloseSubmarine(swapId);
        this.submarineCoopCloseDone.add(swapId);
        logger.log(LOG_TAG, `Cooperative submarine close sent for ${swapId}`);
      } catch (error) {
        // Not marked done, so the next status tick retries.
        logger.error(
          LOG_TAG,
          `Cooperative submarine close failed for ${swapId}: ${errorMessage(error)}`,
        );
      }
    });
  }

  // ============================================
  // STATUS POLLING
  // ============================================

  /**
   * Start polling for status updates. Each poller runs a series of fetches whose delay doubles
   * (`lnSwapPollDelay`), so a stuck order costs a handful of attempts per session, and retires
   * once the order's age leaves the automatic retry window, which no restart can rewind. A start
   * on an order already polled, which is what a foreground resume does, keeps its series and
   * fetches once right away. The WebSocket stays the fast path for status changes, and its
   * subscription lives with the poller: a status pushed for an order past the window would run
   * the chain check and a claim all the same.
   */
  private startStatusPolling(
    swapId: string,
    kind: LnSwapKind,
    createdAt: Date,
    apiUrl?: string,
  ): void {
    const entry = this.activePolling.get(swapId);
    if (entry) {
      // A resume fetch that is due takes the series' turn, or the overdue tick that fires right
      // after a long background stay would fetch a second time.
      if (!this.fetchIfDue(entry)) this.fetchAndUpdateStatus(swapId, kind, apiUrl);
      return;
    }

    const now = Date.now();
    const createdAtMs = createdAt.getTime();
    const delayMs = lnSwapPollDelay(now - createdAtMs, 0);
    if (delayMs === undefined) {
      logger.log(LOG_TAG, `Automatic retries ended for ${swapId}; fetching once, then manual only`);
      this.fetchAndUpdateStatus(swapId, kind, apiUrl);
      return;
    }

    logger.log(LOG_TAG, `Starting status polling for ${swapId}`);

    this.ws.subscribe(swapId);
    const intervalId = setInterval(() => this.pollTick(swapId), LN_SWAP_POLL_BASE_MS);

    this.activePolling.set(swapId, {
      swapId,
      kind,
      apiUrl,
      createdAt: createdAtMs,
      attempt: 0,
      nextDueAt: now + delayMs,
      intervalId,
    });

    // Initial fetch — must come after activePolling.set() so stopPolling()
    // can find the entry if the fetch resolves to a final state immediately
    this.fetchAndUpdateStatus(swapId, kind, apiUrl);
  }

  private pollTick(swapId: string): void {
    const entry = this.activePolling.get(swapId);
    if (entry) this.fetchIfDue(entry);
  }

  /**
   * Fetches when the series is due and schedules the next fetch; retires the poller once the
   * order's age leaves the window. Returns whether it fetched.
   */
  private fetchIfDue(entry: PollingEntry): boolean {
    const { swapId } = entry;
    const now = Date.now();
    const nextAttempt = this.isAwaitingPayment(entry) ? 0 : entry.attempt + 1;
    const delayMs = lnSwapPollDelay(now - entry.createdAt, nextAttempt);
    if (delayMs === undefined) {
      logger.log(LOG_TAG, `Automatic retries ended for ${swapId}; manual retry only from here`);
      this.stopPolling(swapId);
      this.ws.unsubscribe(swapId);
      return false;
    }
    // A due time further off than the longest delay means the clock was set back.
    const due = now >= entry.nextDueAt || entry.nextDueAt - now > LN_SWAP_POLL_MAX_MS;
    if (!due) return false;

    entry.attempt = nextAttempt;
    entry.nextDueAt = now + delayMs;
    this.fetchAndUpdateStatus(swapId, entry.kind, entry.apiUrl);
    return true;
  }

  /** The provider's status moved, so the step it calls for is worth trying soon: the series starts over. */
  private restartPollSeries(swapId: string): void {
    const entry = this.activePolling.get(swapId);
    if (!entry) return;
    entry.attempt = 0;
    // Due at the next tick. This runs once the fetch has returned, so a base delay counted from
    // here ends just after the tick 15 s on, and the retry would land at 30 s.
    entry.nextDueAt = Date.now();
  }

  /**
   * Whether the order still waits for its payment. A poll there is one cheap status GET, and
   * the receive screen has no channel of its own, so the series stays at its base delay and
   * grows only once a settlement step can fail.
   */
  private isAwaitingPayment(entry: PollingEntry): boolean {
    return (
      entry.lastStatus === undefined ||
      this.mapLnSwapStatus(entry.lastStatus) === SwapOrderStatus.WAITING
    );
  }

  /**
   * Stop polling for a specific swap
   */
  private stopPolling(swapId: string): void {
    const entry = this.activePolling.get(swapId);
    if (entry) {
      clearInterval(entry.intervalId);
      this.activePolling.delete(swapId);
      logger.log(LOG_TAG, `Stopped polling for ${swapId}`);
    }
  }

  /**
   * Forget swaps whose orders are about to be deleted. Their pollers cannot retire on
   * their own once the rows and keys are gone: the status handler fails to claim with
   * "Keypair not found", never reaches its terminal branch, and keeps retrying on every
   * due tick until the automatic retry window ends.
   */
  stopTracking(swapIds: readonly string[]): void {
    for (const swapId of swapIds) {
      this.stopPolling(swapId);
      this.ws.unsubscribe(swapId);
    }
  }

  private async failWithMismatchedSecrets(swapId: string): Promise<void> {
    this.stopTracking([swapId]);
    await swapOrderStorage.updateStatus(swapId, SwapOrderStatus.FAILED, {
      errorMessage: SwapOrderErrorMessage.SWAP_SECRETS_MISMATCH,
    });
  }

  /**
   * Settle one swap now, from the Swap Orders screen: claim (reverse) or refund (submarine)
   * without waiting for a provider status, then re-attach its status channel. The return
   * value only picks the toast.
   */
  async retrySettlement(orderId: string): Promise<LnSettlementRetryOutcome> {
    const order = await swapOrderStorage.getOrder(orderId);
    if (!order || order.status === SwapOrderStatus.ABANDONED) return 'failed';
    const kind = getLnSwapKind(order);

    try {
      await this.ensureSwapInNative(orderId);
    } catch (error) {
      logger.warn(LOG_TAG, `Could not restore swap ${orderId} in native:`, error);
      if (error instanceof LnSwapSecretsMismatchError) {
        await this.failWithMismatchedSecrets(orderId);
      }
      return 'failed';
    }

    // A claiming order already carries a txid, so the txid alone cannot tell what this retry did.
    let claimOnItsWay = false;
    if (kind === LnSwapKind.REVERSE) {
      await this.runOnce(this.claimInFlight, orderId, async () => {
        claimOnItsWay = await this.attemptClaim(orderId);
      });
    } else {
      await this.runOnce(this.refundInFlight, orderId, () => this.attemptRefund(orderId));
    }

    // Settle first: a poll racing the claim could write an older status over COMPLETED.
    this.stopPolling(orderId);
    this.startStatusPolling(orderId, kind, order.createdAt, order.lnApiUrl);

    const after = await swapOrderStorage.getOrder(orderId);
    // A reverse order's refund pays the provider, so it is the user's loss, not a settlement.
    if (kind === LnSwapKind.REVERSE && after?.refundTxHash) return 'failed';
    if (kind === LnSwapKind.REVERSE) {
      const claimed =
        claimOnItsWay ||
        after?.status === SwapOrderStatus.COMPLETED ||
        (!!after?.claimTxHash && after.claimTxHash !== order.claimTxHash);
      if (claimed) return 'settled';
    } else if (after?.claimTxHash || after?.refundTxHash) {
      return 'settled';
    }
    if (kind === LnSwapKind.REVERSE && after?.status === SwapOrderStatus.FAILED) return 'failed';
    // A reverse order that expires during the retry lost its lockup to the provider's refund.
    const lockupRefunded =
      kind === LnSwapKind.REVERSE &&
      order.status !== SwapOrderStatus.EXPIRED &&
      after?.status === SwapOrderStatus.EXPIRED;
    return lockupRefunded ? 'failed' : 'pending';
  }

  /**
   * Stop all active polling
   */
  private stopAllPolling(): void {
    this.activePolling.forEach(entry => {
      clearInterval(entry.intervalId);
    });
    this.activePolling.clear();
    logger.log(LOG_TAG, 'Stopped all polling');
  }

  /**
   * Fetch status from Boltz API and update
   */
  private async fetchAndUpdateStatus(
    swapId: string,
    kind: LnSwapKind,
    apiUrl?: string,
  ): Promise<void> {
    try {
      const status = await this.clientFor(kind, apiUrl).getSwapStatus(swapId);
      await this.handleStatusUpdate(swapId, status);
    } catch (error) {
      // Only the API's own 404 means "no such swap"; a proxy's status page has no JSON body.
      const providerSaysUnknown =
        error instanceof HttpError && error.status === 404 && error.body !== undefined;
      if (!providerSaysUnknown) {
        logger.error(LOG_TAG, `Error fetching status for ${swapId}:`, error);
        return;
      }
      await this.handleUnknownSwap(swapId);
    }
  }

  /** The provider does not know a swap we are polling. */
  private async handleUnknownSwap(swapId: string): Promise<void> {
    const order = await swapOrderStorage.getByOrderId(swapId);
    // A failed read looks like a missing row; the next tick reads again.
    if (!order) return;

    if (TERMINAL_STATUSES.includes(order.status as SwapOrderStatus)) {
      this.stopPolling(swapId);
      this.ws.unsubscribe(swapId);
      return;
    }

    if (!canWriteOffUnknownSwap(order)) {
      if (!this.unknownSwapWarned.has(swapId)) {
        this.unknownSwapWarned.add(swapId);
        logger.warn(LOG_TAG, `Swap ${swapId} unknown to the provider while funds are at stake`);
      }
      if (await this.isForgottenSendPaid(order)) {
        logger.log(LOG_TAG, `Lockup of ${swapId} was claimed with the preimage; completing it`);
        await swapOrderStorage.updateStatus(swapId, SwapOrderStatus.COMPLETED);
        await this.retireSettledSwap(swapId, LnSwapKind.SUBMARINE);
        return;
      }
      await this.refundIfTimelockPassed(order);
      // The chain decides a receive past WAITING, with or without the provider. Not only a
      // CLAIMING one: a claim the node refused puts the order back to EXCHANGING.
      if (getLnSwapKind(order) === LnSwapKind.REVERSE) {
        await this.runOnce(this.claimInFlight, swapId, () => this.attemptClaim(swapId));
        // No provider status will ever retire this swap, so a confirmed claim does it here.
        const after = await swapOrderStorage.getByOrderId(swapId);
        if (after?.status === SwapOrderStatus.COMPLETED) {
          await this.retireSettledSwap(swapId, LnSwapKind.REVERSE);
        }
      }
      return;
    }

    logger.warn(LOG_TAG, `Swap ${swapId} not found by the provider, marking as invalid`);
    await swapOrderStorage.updateStatus(swapId, SwapOrderStatus.INVALID, {
      errorMessage: SwapOrderErrorMessage.SWAP_ID_NOT_FOUND,
    });
    await lnSwapKeyStorage.deleteKeys(swapId, getLnSwapKind(order));
    this.stopPolling(swapId);
    this.ws.unsubscribe(swapId);
  }

  private async isForgottenSendPaid(order: DbSwapOrder): Promise<boolean> {
    if (getLnSwapKind(order) !== LnSwapKind.SUBMARINE) return false;
    try {
      const { hashlock } = JSON.parse(order.boltzSwapScript ?? '{}');
      if (!hashlock || !order.depositAddress) return false;
      return await isSubmarineLockupClaimed(
        order.depositAddress,
        hashlock,
        this.getChainConfig().network,
      );
    } catch (error) {
      logger.warn(
        LOG_TAG,
        `Could not read the lockup of ${order.orderId}:`,
        esploraErrorForLog(error),
      );
      return false;
    }
  }

  /**
   * Resume Lightning swaps from the database: every active order, plus terminal orders
   * that still owe a settlement and whose secrets we still hold, unless those secrets proved
   * unable to settle it. Each gets one status fetch now, and a poller only while its age is
   * inside the automatic retry window. A submarine row without a recorded lockup txid counts
   * too: the txid is written only after the broadcast returns.
   *
   * Also restores swaps in native UniFFI module memory from saved JSON
   */
  async resumePollingForActiveOrders(): Promise<void> {
    try {
      // Flip deadline-passed WAITING rows before selecting, on startup and foreground alike.
      await swapOrderStorage.markExpiredOrders();

      const activeOrders = await swapOrderStorage.getActiveOrders(undefined, {
        serviceType: ServiceType.BOLTZ,
      });
      const terminalOrders = await swapOrderStorage.getTerminalOrdersAwaitingSettlement(
        Date.now() - LN_SWAP_AUTOMATIC_RETRY_WINDOW_MS,
        { serviceType: ServiceType.BOLTZ },
      );
      const unsettledOrders: DbSwapOrder[] = [];
      for (const order of terminalOrders) {
        if (!hasMismatchedSwapSecrets(order) && (await this.holdsSecrets(order))) {
          unsettledOrders.push(order);
        }
      }

      const ordersToMonitor = [...activeOrders, ...unsettledOrders];

      logger.log(
        LOG_TAG,
        `Resuming polling for ${activeOrders.length} active + ${unsettledOrders.length} unsettled Lightning swaps`,
      );

      for (const order of ordersToMonitor) {
        const kind = getLnSwapKind(order);

        // Try to restore swap in native memory
        try {
          await this.ensureSwapInNative(order.orderId);
        } catch (error) {
          logger.warn(LOG_TAG, `Could not restore swap ${order.orderId} in native:`, error);
          // Continue anyway - status polling will still work
        }

        this.startStatusPolling(order.orderId, kind, order.createdAt, order.lnApiUrl);
      }
    } catch (error) {
      logger.error(LOG_TAG, 'Error resuming polling:', error);
    }
  }

  /** Whether a manual claim or refund of this order can be signed on this device. */
  async canSignSettlement(orderId: string): Promise<boolean> {
    const order = await swapOrderStorage.getOrder(orderId);
    return !!order && (await this.holdsSecrets(order));
  }

  /**
   * Whether the order's secrets are still in secure storage - a reverse swap also needs
   * its preimage. A keychain that does not answer proves nothing, so the row stays watched.
   */
  private async holdsSecrets(order: DbSwapOrder): Promise<boolean> {
    const kind = getLnSwapKind(order);
    try {
      if (!(await lnSwapKeyStorage.getKeypair(order.orderId, kind))) return false;
      return (
        kind !== LnSwapKind.REVERSE || !!(await lnSwapKeyStorage.getPreimage(order.orderId, kind))
      );
    } catch (error) {
      logger.warn(LOG_TAG, `Keys of ${order.orderId} unreadable, keeping it watched:`, error);
      return true;
    }
  }

  // ============================================
  // PROVIDER INTERFACE
  // ============================================

  supportsSwapType(type: SwapType): boolean {
    return type === SwapType.LIGHTNING_SWAP;
  }
}
