/**
 * SideShift Provider
 *
 * Provider for SideShift cross-chain swaps (alt-USDt → L-USDt).
 * Supports both variable-rate (receive flow) and fixed-rate (send flow) orders.
 *
 * SideShift handles:
 * - Cross-chain swaps: External USDT (ETH, TRON, BSC, Solana, Polygon) → L-USDT
 * - Other cross-chain conversions to Liquid assets
 *
 * SideShift is a variable-rate provider: the user does NOT need to specify
 * an amount before creating a receive order (needsAmountForReceive = false).
 *
 * API Documentation: https://sideshift.ai/api
 */

import {
  SwapQuote,
  SwapOrder,
  SwapType,
  SwapFlowState,
  SwapOrderStatus,
  SwapOrderErrorMessage,
  ServiceType,
  OrderType,
  GetQuoteParams,
  isBtcLusdtShiftPair,
} from '../types';
import {
  SwapProviderError,
  SwapProviderErrorCode,
  classifyPegError,
  withCrossChainErrorHandling,
} from '../errors';
import { readProviderLimitRange, readProviderRate } from '../crossChainProviderSelection';
import { getPegBitcoinFeeRate } from '../swapLimits';
import { BaseSwapProvider } from './SwapProviderInterface';
import type { CrossChainSwapProvider, ProviderAvailability } from './SwapProviderInterface';
import { TtlCache, type TtlCacheEntry } from '../../../utils/TtlCache';
import { swapOrderStorage } from '../SwapOrderStorage';
import {
  getSideShiftClient,
  SideShiftHttpError,
  SIDESHIFT_CONFIG,
  toSideShiftAssetId,
  toSideShiftDecimal,
  fromSideShiftDecimal,
  mapSideShiftStatus,
  isSideShiftFinalStatus,
} from '../sideshift';
import type { SideShiftClient, SideShiftFixedOrderResponse } from '../sideshift';
import type { NetworkService } from '../../network/NetworkService';
import { GdkError, NETWORK_NOT_INITIALIZED } from '../../gdk/errors';
import { Asset, AssetId } from '../../wallet/types';
import { walletService } from '../../wallet/WalletService';
import { feeEstimateService } from '../../fee/FeeEstimateService';
import { LIQUID_DEFAULT_FEE_RATE } from '../../fee/constants';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'SideShiftProvider';

// Maximum polling duration before giving up (24 hours)
const MAX_POLL_DURATION_MS = 24 * 60 * 60 * 1000;

/**
 * Active polling entry
 */
interface PollingEntry {
  intervalId: ReturnType<typeof setInterval>;
  startedAt: number;
}

/** `quote.providerData` shape getQuote writes and executeSwap reads back. */
interface SideShiftQuoteProviderData {
  serviceType: ServiceType.SIDESHIFT;
  feePercent: number;
  sideShiftQuoteId?: string;
  sideShiftQuoteExpiresAt?: number;
}

/** `order.providerData` shape executeSwap's result carries for UI display. */
interface SideShiftOrderProviderData {
  serviceType: ServiceType.SIDESHIFT;
  depositMin: number;
  depositMax: number;
  settleCoinNetworkFee?: number;
}

export class SideShiftProvider extends BaseSwapProvider implements CrossChainSwapProvider {
  readonly name = 'SideShift';

  /** SideShift does NOT require amount for receive orders (variable-rate) */
  readonly needsAmountForReceive = false;

  private client: SideShiftClient;
  private _liquidNetwork: NetworkService | null = null;
  private _bitcoinNetwork: NetworkService | null = null;
  private activePolling = new Map<string, PollingEntry>();

  private readonly availability = new TtlCache<'permissions', ProviderAvailability>();
  /**
   * A failed check is still cached, or a rate-limiting API gets hammered by every caller —
   * but only briefly, so a moment offline can't outlive the connection coming back.
   */
  private static readonly AVAILABILITY_TTL_MS: Record<ProviderAvailability, number> = {
    allowed: 5 * 60 * 1000,
    blocked: 5 * 60 * 1000,
    unknown: 15 * 1000,
  };

  constructor() {
    super();
    this.client = getSideShiftClient();
    logger.log(LOG_TAG, 'Created');
  }

  /**
   * Initialize provider
   */
  initialize(liquidNetwork: NetworkService, bitcoinNetwork: NetworkService): void {
    this._liquidNetwork = liquidNetwork;
    this._bitcoinNetwork = bitcoinNetwork;
    this.ready = true;
    logger.log(LOG_TAG, 'Initialized');
  }

  // ============================================
  // PERMISSIONS
  // ============================================

  async checkAvailability(): Promise<ProviderAvailability> {
    return this.availability.get('permissions', () => this.requestAvailability());
  }

  private async requestAvailability(): Promise<TtlCacheEntry<ProviderAvailability>> {
    let value: ProviderAvailability;

    try {
      const { createShift } = await this.client.checkPermissions();
      value = createShift ? 'allowed' : 'blocked';
      logger.log(LOG_TAG, `Availability check: createShift=${createShift}`);
    } catch (error) {
      value = 'unknown';
      logger.warn(LOG_TAG, 'Availability check failed, SideShift status unknown', error);
    }

    return { value, ttlMs: SideShiftProvider.AVAILABILITY_TTL_MS[value] };
  }

  // ============================================
  // QUOTE
  // ============================================

  async getQuote(params: GetQuoteParams): Promise<SwapQuote> {
    const { sendAsset, receiveAsset, sendAmount, senderPaysFees = false, mode = 'fixed' } = params;
    const isWalletDepositPair = isBtcLusdtShiftPair(sendAsset, receiveAsset);
    logger.log(
      LOG_TAG,
      `getQuote: ${sendAsset.ticker} → ${receiveAsset.ticker}, amount=${sendAmount}, senderPaysFees=${senderPaysFees}, mode=${mode}`,
    );

    return withCrossChainErrorHandling({ provider: this.name, operation: 'quote' }, async () => {
      // Map assets to SideShift IDs
      const fromSideShift = toSideShiftAssetId(sendAsset.id);
      const toSideShift = toSideShiftAssetId(receiveAsset.id);

      // Get pair info (rate + limits)
      const pairInfo = await this.client.getPairInfo(fromSideShift.id, toSideShift.id);

      const rate = readProviderRate({ provider: this.name, rate: parseFloat(pairInfo.rate) });
      const { minAmount, maxAmount } = readProviderLimitRange({
        provider: this.name,
        minAmount: fromSideShiftDecimal(pairInfo.min, sendAsset),
        maxAmount: fromSideShiftDecimal(pairInfo.max, sendAsset),
      });

      // Calculate service fee estimate from pair rate
      let serviceFee =
        sendAmount > 0 ? Math.round((sendAmount * SIDESHIFT_CONFIG.serviceFeePercent) / 100) : 0;

      // Fixed mode with an amount: request a quote to lock the rate and use the API's
      // settleAmount as the receive amount. Without a quote, executeSwap opens a variable shift.
      let quoteId: string | undefined;
      let quoteExpiresAt: number | undefined;
      let receiveAmount = 0;
      let quoteSendAmount = sendAmount;

      // The quote rate (from fixed-rate quote) is preferred over the pair rate
      // because it's the locked rate the user will actually get.
      let quoteRate: number | undefined;

      // Pre-flight validation in both modes: reject amounts outside provider limits.
      // Skip when senderPaysFees because sendAmount is a settle amount — comparing
      // against deposit limits is incorrect. The API returns errors the caller handles.
      if (sendAmount > 0 && !senderPaysFees) {
        if (sendAmount < minAmount) {
          throw new SwapProviderError({
            code: SwapProviderErrorCode.BELOW_MINIMUM,
            message: 'Amount below minimum',
            asset: sendAsset,
            minAmount,
          });
        }
        if (sendAmount > maxAmount) {
          throw new SwapProviderError({
            code: SwapProviderErrorCode.ABOVE_MAXIMUM,
            message: 'Amount above maximum',
            asset: sendAsset,
            maxAmount,
          });
        }
      }

      if (sendAmount > 0 && mode === 'fixed') {
        // Request fixed-rate quote — failures propagate to caller.
        // No fallback to pair-rate estimate (silently degrading from
        // fixed-rate to variable-rate masks errors).
        //
        // When senderPaysFees: sendAmount is what the recipient should receive (settle),
        // so we pass settleAmount and let the API calculate the higher depositAmount.
        // When !senderPaysFees: sendAmount is the deposit, fees deducted from recipient.
        const quoteResponse = await this.client.requestQuote({
          depositCoin: fromSideShift.coin,
          depositNetwork: fromSideShift.network,
          settleCoin: toSideShift.coin,
          settleNetwork: toSideShift.network,
          affiliateId: SIDESHIFT_CONFIG.affiliateId,
          ...(senderPaysFees
            ? { settleAmount: toSideShiftDecimal(sendAmount, receiveAsset) }
            : { depositAmount: toSideShiftDecimal(sendAmount, sendAsset) }),
        });
        quoteId = quoteResponse.id;
        quoteExpiresAt = new Date(quoteResponse.expiresAt).getTime();
        quoteRate = readProviderRate({ provider: this.name, rate: parseFloat(quoteResponse.rate) });

        if (senderPaysFees) {
          // sendAmount = what recipient gets (exact settle amount)
          // depositAmount from API = what sender must deposit (higher)
          quoteSendAmount = fromSideShiftDecimal(quoteResponse.depositAmount, sendAsset);
          receiveAmount = sendAmount;
          serviceFee = Math.max(0, quoteSendAmount - receiveAmount);
          logger.log(
            LOG_TAG,
            `Fixed-rate quote (senderPaysFees): ${quoteId}, depositAmount=${quoteResponse.depositAmount}, settleAmount=${sendAmount}`,
          );
        } else {
          receiveAmount = fromSideShiftDecimal(quoteResponse.settleAmount, receiveAsset);
          // For fixed-rate orders, serviceFee = total cost (service + network + spread):
          // depositAmount - settleAmount
          serviceFee = isWalletDepositPair ? 0 : Math.max(0, sendAmount - receiveAmount);
          logger.log(
            LOG_TAG,
            `Fixed-rate quote obtained: ${quoteId}, settleAmount=${quoteResponse.settleAmount}`,
          );
        }
      }

      return {
        id: this.generateQuoteId(),
        type: SwapType.CROSS_CHAIN_SWAP,
        sendAsset,
        receiveAsset,
        sendAmount: quoteSendAmount,
        receiveAmount,
        exchangeRate: quoteRate ?? rate,
        networkFee: 0,
        serviceFee,
        ...(isWalletDepositPair && { includedFeePercent: SIDESHIFT_CONFIG.serviceFeePercent }),
        minAmount,
        maxAmount,
        expiresAt: quoteExpiresAt ?? Date.now() + 30 * 60 * 1000, // 30 minutes fallback
        providerData: {
          serviceType: ServiceType.SIDESHIFT,
          feePercent: SIDESHIFT_CONFIG.serviceFeePercent,
          ...(quoteId && { sideShiftQuoteId: quoteId }),
          ...(quoteExpiresAt && { sideShiftQuoteExpiresAt: quoteExpiresAt }),
        } satisfies SideShiftQuoteProviderData,
      };
    });
  }

  async createOrder(quote: SwapQuote): Promise<SwapOrder | undefined> {
    if (!isBtcLusdtShiftPair(quote.sendAsset, quote.receiveAsset)) {
      return undefined;
    }

    const [settle, refund] = await Promise.all([
      this.networkFor(quote.receiveAsset).getReceiveAddress(),
      this.networkFor(quote.sendAsset).getReceiveAddress(),
    ]);
    if (!settle?.address || !refund?.address) {
      throw new Error('Failed to get the settle or refund address');
    }

    const shift = await withCrossChainErrorHandling(
      { provider: this.name, operation: 'orderCreation' },
      () => this.createPairShift(quote, settle.address, refund.address),
    );

    const feeRate = this.depositFeeRate(quote.sendAsset);
    let estimate: { fee: number };
    try {
      estimate = await walletService.estimateFee({
        address: shift.depositAddress,
        amount: quote.sendAmount,
        assetId: quote.sendAsset.id,
        feeRate,
        sendAll: false,
      });
    } catch (error) {
      throw classifyPegError(error);
    }
    logger.log(
      LOG_TAG,
      `Shift ${shift.id} opened, deposit fee=${estimate.fee} at ${feeRate} sat/vB`,
    );

    return {
      id: this.generateOrderId(),
      quote: { ...quote, depositTxFee: { amount: estimate.fee, feeRate } },
      status: SwapFlowState.PENDING_EXECUTION,
      serviceOrderId: shift.id,
      depositAddress: shift.depositAddress,
      settleAddress: settle.address,
      refundAddress: refund.address,
      expiresAt: new Date(shift.expiresAt).getTime(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  }

  private async createPairShift(
    quote: SwapQuote,
    settleAddress: string,
    refundAddress: string,
  ): Promise<SideShiftFixedOrderResponse> {
    const quoteData = quote.providerData as SideShiftQuoteProviderData | undefined;
    const quoteId = quoteData?.sideShiftQuoteId;
    const quoteExpiresAt = quoteData?.sideShiftQuoteExpiresAt;
    if (
      !quoteId ||
      !quoteExpiresAt ||
      quoteExpiresAt - Date.now() <= SIDESHIFT_CONFIG.quoteExpiryBufferMs
    ) {
      throw new SwapProviderError({
        code: SwapProviderErrorCode.CROSS_CHAIN_QUOTE_EXPIRED,
        message: 'Fixed-rate quote is missing or has expired',
      });
    }

    const shift = await this.client.createFixedOrder({
      quoteId,
      settleAddress,
      refundAddress,
      affiliateId: SIDESHIFT_CONFIG.affiliateId,
    });

    const from = toSideShiftAssetId(quote.sendAsset.id);
    const to = toSideShiftAssetId(quote.receiveAsset.id);
    const echoesQuote =
      shift.quoteId === quoteId &&
      !!shift.depositAddress &&
      shift.depositCoin === from.coin &&
      shift.depositNetwork === from.network &&
      shift.settleCoin === to.coin &&
      shift.settleNetwork === to.network &&
      shift.settleAddress === settleAddress &&
      shift.refundAddress === refundAddress &&
      fromSideShiftDecimal(shift.depositAmount, quote.sendAsset) === quote.sendAmount &&
      fromSideShiftDecimal(shift.settleAmount, quote.receiveAsset) === quote.receiveAmount &&
      Number.isFinite(new Date(shift.expiresAt).getTime());
    if (!echoesQuote) {
      throw new SwapProviderError({
        code: SwapProviderErrorCode.SWAP_ORDER_MISMATCH,
        message:
          `Shift ${shift.id} returned ${shift.depositAmount} ${shift.depositCoin}/` +
          `${shift.depositNetwork} -> ${shift.settleAmount} ${shift.settleCoin}/` +
          `${shift.settleNetwork}, expected quote ${quoteId}: ${quote.sendAmount} ${from.id} -> ` +
          `${quote.receiveAmount} ${to.id}`,
      });
    }
    return shift;
  }

  private networkFor(asset: Asset): NetworkService {
    const network = asset.isBTC() ? this._bitcoinNetwork : this._liquidNetwork;
    if (!network) {
      throw new GdkError(NETWORK_NOT_INITIALIZED);
    }
    return network;
  }

  private depositFeeRate(asset: Asset): number {
    return asset.isBTC()
      ? getPegBitcoinFeeRate(feeEstimateService.getCachedRates())
      : LIQUID_DEFAULT_FEE_RATE;
  }

  // ============================================
  // SWAP EXECUTION
  // ============================================

  async executeSwap(order: SwapOrder): Promise<SwapOrder> {
    if (isBtcLusdtShiftPair(order.quote.sendAsset, order.quote.receiveAsset)) {
      return this.executePairDeposit(order);
    }
    const sendAssetId = order.quote.sendAsset.id;
    const settleAddress = order.settleAddress;
    logger.log(LOG_TAG, `executeSwap: orderId=${order.id}, sendAsset=${sendAssetId}`);

    return withCrossChainErrorHandling(
      { provider: this.name, operation: 'orderCreation' },
      async () => {
        // Flow for cross-chain to Liquid:
        // 1. POST /shifts/fixed or /shifts/variable - Create shift
        // 2. Receive deposit address for source chain (e.g., ETH USDT address)
        // 3. User deposits to that address (external wallet or integrated)
        // 4. Poll GET /shifts/{id} for status updates
        // 5. SideShift sends L-USDT to our Liquid address
        //
        // Status flow:
        // - waiting: Waiting for deposit
        // - pending: Deposit detected, processing
        // - settling: Sending to destination
        // - settled: Complete
        // - refund/expired: Failed states

        if (!settleAddress) {
          throw new SwapProviderError({
            code: SwapProviderErrorCode.INVALID_ADDRESS,
            message: 'Settle address is required',
          });
        }

        // Map assets to SideShift IDs
        const fromSideShift = toSideShiftAssetId(order.quote.sendAsset.id);
        const toSideShift = toSideShiftAssetId(order.quote.receiveAsset.id);

        // Check if we have a fixed-rate quote
        const quoteProviderData = order.quote.providerData as
          | SideShiftQuoteProviderData
          | undefined;
        const quoteId = quoteProviderData?.sideShiftQuoteId;
        const quoteExpiresAt = quoteProviderData?.sideShiftQuoteExpiresAt;

        let depositAddress: string;
        let serviceOrderId: string;
        let expiresAt: number;
        let depositMin: number;
        let depositMax: number;
        let orderType: OrderType;
        let settleCoinNetworkFee: number | undefined;

        // Determine order type: fixed-rate (with valid quote), variable-rate (no quote), or expired (throw)
        const hasFixedQuote = !!(quoteId && quoteExpiresAt);
        if (hasFixedQuote) {
          const now = Date.now();
          if (quoteExpiresAt - now <= SIDESHIFT_CONFIG.quoteExpiryBufferMs) {
            // User confirmed a specific fixed rate — don't silently fall back to variable rate
            throw new SwapProviderError({
              code: SwapProviderErrorCode.CROSS_CHAIN_QUOTE_EXPIRED,
              message: 'Fixed-rate quote has expired. Please try again to get a fresh rate.',
            });
          }
        }

        // Refund address handling:
        // SideShift's refundAddress must be on the DEPOSIT chain (the chain funds come FROM).
        // - Receive flow (alt-USDt → L-USDt): deposit is from external chain (ETH/TRON/etc.)
        //   that AQUA doesn't hold keys for — no refund address provided. SideShift handles
        //   refunds via their website in this case.
        // - Send flow (L-USDt → alt-USDt, not yet implemented): deposit is from Liquid —
        //   caller should set order.refundAddress to a Liquid receive address.
        const refundAddress = order.refundAddress;

        if (hasFixedQuote) {
          const response = await this.client.createFixedOrder({
            quoteId: quoteId!,
            settleAddress,
            affiliateId: SIDESHIFT_CONFIG.affiliateId,
            ...(refundAddress && { refundAddress }),
          });

          depositAddress = response.depositAddress;
          serviceOrderId = response.id;
          expiresAt = new Date(response.expiresAt).getTime();
          depositMin = fromSideShiftDecimal(response.depositMin, order.quote.sendAsset);
          depositMax = fromSideShiftDecimal(response.depositMax, order.quote.sendAsset);
          orderType = OrderType.FIXED;

          logger.log(LOG_TAG, `Fixed order created: ${serviceOrderId}`);
        } else {
          // Variable-rate order
          const response = await this.client.createVariableOrder({
            depositCoin: fromSideShift.coin,
            depositNetwork: fromSideShift.network,
            settleCoin: toSideShift.coin,
            settleNetwork: toSideShift.network,
            settleAddress,
            affiliateId: SIDESHIFT_CONFIG.affiliateId,
            ...(refundAddress && { refundAddress }),
          });

          depositAddress = response.depositAddress;
          serviceOrderId = response.id;
          expiresAt = new Date(response.expiresAt).getTime();
          depositMin = fromSideShiftDecimal(response.depositMin, order.quote.sendAsset);
          depositMax = fromSideShiftDecimal(response.depositMax, order.quote.sendAsset);
          orderType = OrderType.VARIABLE;

          if (response.settleCoinNetworkFee) {
            settleCoinNetworkFee = fromSideShiftDecimal(
              response.settleCoinNetworkFee,
              order.quote.receiveAsset,
            );
          }

          logger.log(LOG_TAG, `Variable order created: ${serviceOrderId}`);
        }

        // Persist to database
        await this.persistCrossChainOrder({
          order,
          serviceOrderId,
          depositAddress,
          expiresAt,
          serviceType: ServiceType.SIDESHIFT,
          orderType,
          feePercent: SIDESHIFT_CONFIG.serviceFeePercent,
        });

        // Start status polling
        this.startStatusPolling(serviceOrderId);

        // Return updated order
        const result: SwapOrder = {
          ...order,
          status: SwapFlowState.PENDING_EXECUTION,
          depositAddress,
          serviceOrderId,
          expiresAt,
          providerData: {
            ...order.providerData,
            serviceType: ServiceType.SIDESHIFT,
            depositMin,
            depositMax,
            ...(settleCoinNetworkFee !== undefined && { settleCoinNetworkFee }),
          } satisfies SideShiftOrderProviderData,
          updatedAt: Date.now(),
        };

        return result;
      },
    );
  }

  private async executePairDeposit(order: SwapOrder): Promise<SwapOrder> {
    const { quote, serviceOrderId, depositAddress, expiresAt } = order;
    const isLiquidDeposit = !quote.sendAsset.isBTC();
    let persistedOrderId: string | undefined;

    try {
      if (!serviceOrderId || !depositAddress || expiresAt === undefined) {
        throw new Error('Missing shift - order was not created via createOrder');
      }
      if (expiresAt - Date.now() <= SIDESHIFT_CONFIG.walletDepositBufferMs) {
        throw new SwapProviderError({
          code: SwapProviderErrorCode.CROSS_CHAIN_QUOTE_EXPIRED,
          message: `Shift ${serviceOrderId} expires too soon to pay its deposit`,
        });
      }

      const network = this.networkFor(quote.sendAsset);
      const feeRate = quote.depositTxFee?.feeRate ?? this.depositFeeRate(quote.sendAsset);
      const txDetails = await network.createTransaction({
        addressees: [
          {
            address: depositAddress,
            satoshi: quote.sendAmount,
            ...(isLiquidDeposit && { asset_id: quote.sendAsset.toLiquidId() }),
          },
        ],
        feeRate,
        sendAll: false,
      });
      logger.log(
        LOG_TAG,
        `Deposit tx created: vsize=${txDetails.transaction_vsize}, fee=${txDetails.fee}, rate=${feeRate}`,
      );

      await this.persistCrossChainOrder({
        order,
        serviceOrderId,
        depositAddress,
        serviceType: ServiceType.SIDESHIFT,
        orderType: OrderType.FIXED,
        feePercent: SIDESHIFT_CONFIG.serviceFeePercent,
      });
      persistedOrderId = serviceOrderId;

      const signedTx = await network.signTransaction(txDetails, isLiquidDeposit);
      const broadcastResult = await network.sendTransaction(signedTx, {
        kind: 'send',
        assetId: quote.sendAsset.id,
        amount: quote.sendAmount,
        feeAmount: txDetails.fee,
        createdTx: txDetails,
      });
      const txHash = broadcastResult?.txhash || broadcastResult?.txid;
      logger.log(LOG_TAG, `Deposit for shift ${serviceOrderId} broadcast: ${txHash}`);

      // The deposit has left the wallet: a failed write must not report the swap as failed.
      await swapOrderStorage
        .updateStatus(serviceOrderId, SwapOrderStatus.WAITING, { onchainTxHash: txHash })
        .catch(error =>
          logger.error(LOG_TAG, `Failed to link the deposit to shift ${serviceOrderId}:`, error),
        );
      this.startStatusPolling(serviceOrderId);

      return { ...order, status: SwapFlowState.EXECUTING, txHash, updatedAt: Date.now() };
    } catch (error) {
      return this.buildFailedSwapOrder(order, error, classifyPegError, persistedOrderId);
    }
  }

  // ============================================
  // PROVIDER INTERFACE
  // ============================================

  supportsSwapType(type: SwapType): boolean {
    return type === SwapType.CROSS_CHAIN_SWAP;
  }

  async discardOrder(order: SwapOrder): Promise<void> {
    const { serviceOrderId } = order;
    if (!serviceOrderId) return;

    this.stopPolling(serviceOrderId);
    await this.deleteCrossChainOrder(serviceOrderId);
  }

  // ============================================
  // STATUS POLLING
  // ============================================

  /**
   * Start polling for status updates on an order.
   */
  private startStatusPolling(orderId: string): void {
    if (this.activePolling.has(orderId)) {
      return;
    }

    logger.log(LOG_TAG, `Starting status polling for ${orderId}`);

    const intervalId = setInterval(() => {
      this.fetchAndUpdateStatus(orderId);
    }, SIDESHIFT_CONFIG.pollIntervalMs);

    this.activePolling.set(orderId, { intervalId, startedAt: Date.now() });

    // Initial fetch — must come after activePolling.set() so stopPolling()
    // can find the entry if the fetch resolves to a final state immediately
    this.fetchAndUpdateStatus(orderId);
  }

  /**
   * Fetch status from SideShift API and update database.
   */
  private async fetchAndUpdateStatus(orderId: string): Promise<void> {
    // Check max polling duration
    const entry = this.activePolling.get(orderId);
    if (entry && Date.now() - entry.startedAt > MAX_POLL_DURATION_MS) {
      logger.warn(LOG_TAG, `Max polling duration exceeded for order: ${orderId}`);
      this.stopPolling(orderId);
      return;
    }

    try {
      const response = await this.client.getOrderStatus(orderId);
      const dbStatus = mapSideShiftStatus(response.status);

      logger.log(LOG_TAG, `Status update for ${orderId}: ${response.status} → ${dbStatus}`);

      // Build update fields
      const updates: {
        onchainTxHash?: string;
        payoutTxHash?: string;
        depositAmount?: string;
        settleAmount?: string;
        errorMessage?: string;
      } = {};

      if (response.depositHash) {
        updates.onchainTxHash = response.depositHash;
      }
      if (response.settleHash) {
        updates.payoutTxHash = response.settleHash;
      }

      // Variable-rate orders take their amounts from the API: the stored ones are the requested
      // amount or 0, not what arrived. Fixed-rate orders keep the quoted amounts unless empty.
      if (response.depositAmount || response.settleAmount) {
        const dbOrder = await swapOrderStorage.getByOrderId(orderId);
        if (dbOrder) {
          const isVariable = dbOrder.orderType === OrderType.VARIABLE;
          const needsDepositUpdate =
            isVariable || !dbOrder.depositAmount || dbOrder.depositAmount === '0';
          const needsSettleUpdate =
            isVariable || !dbOrder.settleAmount || dbOrder.settleAmount === '0';

          if (needsDepositUpdate && response.depositAmount) {
            const sendAsset = Asset.fromId(dbOrder.fromAsset as AssetId);
            updates.depositAmount = String(fromSideShiftDecimal(response.depositAmount, sendAsset));
          }
          if (needsSettleUpdate && response.settleAmount) {
            const receiveAsset = Asset.fromId(dbOrder.toAsset as AssetId);
            updates.settleAmount = String(
              fromSideShiftDecimal(response.settleAmount, receiveAsset),
            );
          }
        }
      }

      // Update database
      await swapOrderStorage.updateStatus(orderId, dbStatus, updates);

      // Stop polling if status is final
      if (isSideShiftFinalStatus(response.status)) {
        logger.log(LOG_TAG, `Order ${orderId} reached final status: ${response.status}`);
        this.stopPolling(orderId);
      }
    } catch (error) {
      // 404 = order no longer exists on SideShift → mark as expired and stop polling
      if (error instanceof SideShiftHttpError && error.status === 404) {
        logger.warn(LOG_TAG, `Order ${orderId} not found (404), marking as expired`);
        await swapOrderStorage.updateStatus(orderId, SwapOrderStatus.EXPIRED, {
          errorMessage: SwapOrderErrorMessage.ORDER_NOT_FOUND,
        });
        this.stopPolling(orderId);
        return;
      }
      logger.error(LOG_TAG, `Error fetching status for ${orderId}:`, error);
    }
  }

  /**
   * Stop polling for a specific order.
   */
  private stopPolling(orderId: string): void {
    const entry = this.activePolling.get(orderId);
    if (entry) {
      clearInterval(entry.intervalId);
      this.activePolling.delete(orderId);
      logger.log(LOG_TAG, `Stopped polling for ${orderId}`);
    }
  }

  /**
   * Stop all active polling.
   * Called during shutdown.
   */
  stopAllPolling(): void {
    this.activePolling.forEach(entry => {
      clearInterval(entry.intervalId);
    });
    this.activePolling.clear();
    logger.log(LOG_TAG, 'Stopped all polling');
  }

  /**
   * Resume polling for active SideShift orders from database.
   * Called on app restart to continue tracking in-progress orders.
   */
  async resumePollingForActiveOrders(): Promise<void> {
    try {
      const sideShiftOrders = await swapOrderStorage.getActiveOrders(undefined, {
        serviceType: ServiceType.SIDESHIFT,
      });

      if (sideShiftOrders.length === 0) {
        logger.log(LOG_TAG, 'No active SideShift orders to resume');
        return;
      }

      logger.log(LOG_TAG, `Resuming polling for ${sideShiftOrders.length} active SideShift orders`);

      for (const order of sideShiftOrders) {
        this.startStatusPolling(order.orderId);
      }
    } catch (error) {
      logger.error(LOG_TAG, 'Error resuming polling:', error);
    }
  }
}
