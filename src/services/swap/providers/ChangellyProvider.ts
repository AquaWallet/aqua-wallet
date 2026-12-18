/**
 * Changelly Provider
 *
 * Provider for Changelly cross-chain swaps (alt-USDt → L-USDt).
 * Supports both fixed-rate (send flow) and variable-rate (receive flow) orders.
 *
 * Changelly handles:
 * - Cross-chain swaps: Alternative to SideShift for external assets → Liquid
 * - Wide range of supported cryptocurrencies
 *
 * Both rate types are supported:
 * - Send flow: fixed-rate (locked price via rateId from quote)
 * - Receive flow: variable-rate (user deposits any amount, no amount needed upfront)
 *
 * API proxied through Ankara at ankara.aquabtc.com — no client-side API key needed.
 *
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
} from '../types';
import { SwapProviderError, SwapProviderErrorCode, withCrossChainErrorHandling } from '../errors';
import { readProviderLimitRange } from '../crossChainProviderSelection';
import { feePercentFromPaidOutShare } from '../swapLimits';
import { BaseSwapProvider } from './SwapProviderInterface';
import type { CrossChainSwapProvider } from './SwapProviderInterface';
import { swapOrderStorage } from '../SwapOrderStorage';
import {
  getChangellyClient,
  ChangellyHttpError,
  CHANGELLY_CONFIG,
  toChangellyAssetId,
  toChangellyDecimal,
  fromChangellyDecimal,
  mapChangellyStatus,
  isChangellyFinalStatus,
} from '../changelly';
import type { ChangellyClient } from '../changelly';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'ChangellyProvider';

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
interface ChangellyQuoteProviderData {
  serviceType: ServiceType.CHANGELLY;
  feePercent: number;
  changellyRateId?: string;
  changellyQuoteExpiresAt?: number;
  changellySenderPaysFees?: boolean;
  changellySettleAmount?: string;
}

/** `order.providerData` shape executeSwap's result carries for UI display. */
interface ChangellyOrderProviderData {
  serviceType: ServiceType.CHANGELLY;
}

export class ChangellyProvider extends BaseSwapProvider implements CrossChainSwapProvider {
  readonly name = 'Changelly';

  /**
   * Changelly requires amount for receive orders (fixed-rate).
   * Both send and receive flows use fixed-rate — user must specify amount upfront,
   * which routes receives through ReceiveAmountScreen first.
   */
  readonly needsAmountForReceive = true;

  private client: ChangellyClient;
  private activePolling = new Map<string, PollingEntry>();

  constructor() {
    super();
    this.client = getChangellyClient();
    logger.log(LOG_TAG, 'Created');
  }

  /**
   * Initialize provider.
   * No network services needed — Changelly API handles everything via Ankara proxy.
   */
  initialize(): void {
    this.ready = true;
    logger.log(LOG_TAG, 'Initialized');
  }

  // ============================================
  // QUOTE
  // ============================================

  async getQuote(params: GetQuoteParams): Promise<SwapQuote> {
    const { sendAsset, receiveAsset, sendAmount, senderPaysFees = false, mode = 'fixed' } = params;
    logger.log(
      LOG_TAG,
      `getQuote: ${sendAsset.ticker} → ${receiveAsset.ticker}, amount=${sendAmount}, senderPaysFees=${senderPaysFees}, mode=${mode}`,
    );

    return withCrossChainErrorHandling({ provider: this.name, operation: 'quote' }, async () => {
      // Map assets to Changelly IDs
      const fromChangelly = toChangellyAssetId(sendAsset.id);
      const toChangelly = toChangellyAssetId(receiveAsset.id);

      // Changelly uses JSON-RPC API:
      // 1. getCurrencies - List available currencies
      // 2. getMinAmount - Get minimum exchange amount
      // 3. getExchangeAmount - Get expected receive amount
      // 4. Apply Changelly fees (typically 0.25% + network fees)

      // Always request a fixed quote to get rate and limits.
      // When sendAmount=0 (limits-only), use a dummy amount to get min/max/rate.
      // When sendAmount>0, use the real amount to get a locked rateId.
      //
      // Risk: if 100 falls outside the pair's actual min/max, the API might reject.
      // In practice Changelly returns limits regardless.
      const isLimitsOnly = sendAmount <= 0;
      const quoteAmountFrom = isLimitsOnly ? '100' : toChangellyDecimal(sendAmount, sendAsset);

      // For senderPaysFees: sendAmount is what recipient should receive (settle amount).
      // Pass amountTo instead of amountFrom so API calculates the higher deposit amount.
      const quoteRequest =
        senderPaysFees && !isLimitsOnly
          ? {
              from: fromChangelly,
              to: toChangelly,
              amountTo: toChangellyDecimal(sendAmount, receiveAsset),
            }
          : { from: fromChangelly, to: toChangelly, amountFrom: quoteAmountFrom };

      // A floating order is cut by a different percent than a fixed quote carries.
      const [quoteResponse, variableFeePercent] = await Promise.all([
        this.client.requestFixedQuote(quoteRequest),
        mode === 'variable'
          ? this.requestVariableFeePercent(fromChangelly, toChangelly, quoteAmountFrom)
          : null,
      ]);

      const rate = parseFloat(quoteResponse.result);
      const { minAmount, maxAmount } = readProviderLimitRange({
        provider: this.name,
        minAmount: fromChangellyDecimal(quoteResponse.minFrom, sendAsset),
        maxAmount: fromChangellyDecimal(quoteResponse.maxFrom, sendAsset),
      });
      const networkFee = fromChangellyDecimal(quoteResponse.networkFee, receiveAsset);

      let quoteSendAmount: number;
      let receiveAmount: number;
      let serviceFee: number;
      let rateId: string | undefined;
      let quoteExpiresAt: number | undefined;

      if (isLimitsOnly) {
        // Limits-only query — no locked rate, no rateId
        quoteSendAmount = 0;
        receiveAmount = 0;
        serviceFee = 0;
      } else if (sendAsset.precision !== receiveAsset.precision) {
        // serviceFee is computed as (depositAmount - settleAmount) in smallest units.
        // This only works when both assets share the same precision.
        // Today all USDt variants are precision=8, but guard against future pairs.
        throw new Error(
          `serviceFee calculation requires matching precision: ` +
            `${sendAsset.id}(${sendAsset.precision}) vs ${receiveAsset.id}(${receiveAsset.precision})`,
        );
      } else {
        // Pre-flight min/max validation (skip when senderPaysFees — sendAmount is settle amount)
        if (!senderPaysFees) {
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

        // Store rateId and expiry only for fixed-mode quotes.
        // Variable-mode quotes (used by the receive flow) intentionally omit these so
        // executeSwap takes the variable-rate path (no refundAddress required).
        if (mode === 'fixed') {
          rateId = quoteResponse.id;
          // Changelly expiredAt is Unix timestamp in seconds
          quoteExpiresAt = quoteResponse.expiredAt * 1000;
        }

        if (senderPaysFees) {
          // sendAmount = what recipient gets (exact settle amount)
          // depositAmount from API = what sender must deposit (higher)
          quoteSendAmount = fromChangellyDecimal(quoteResponse.amountFrom, sendAsset);
          receiveAmount = sendAmount;
          serviceFee = Math.max(0, quoteSendAmount - receiveAmount);
          logger.log(
            LOG_TAG,
            `${mode}-rate quote (senderPaysFees): rateId=${rateId ?? '-'}, depositAmount=${
              quoteResponse.amountFrom
            }, settleAmount=${sendAmount}`,
          );
        } else {
          quoteSendAmount = sendAmount;
          receiveAmount = fromChangellyDecimal(quoteResponse.amountTo, receiveAsset);
          // Service fee = total cost: depositAmount - settleAmount
          serviceFee = Math.max(0, quoteSendAmount - receiveAmount);
          logger.log(
            LOG_TAG,
            `${mode}-rate quote: rateId=${rateId ?? '-'}, settleAmount=${quoteResponse.amountTo}`,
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
        exchangeRate: rate,
        networkFee,
        serviceFee,
        minAmount,
        maxAmount,
        expiresAt: quoteExpiresAt ?? Date.now() + 30 * 60 * 1000,
        providerData: {
          serviceType: ServiceType.CHANGELLY,
          feePercent: variableFeePercent ?? feePercentFromPaidOutShare(rate),
          ...(rateId && { changellyRateId: rateId }),
          ...(quoteExpiresAt && { changellyQuoteExpiresAt: quoteExpiresAt }),
          ...(senderPaysFees &&
            !isLimitsOnly && {
              changellySenderPaysFees: true,
              changellySettleAmount: toChangellyDecimal(sendAmount, receiveAsset),
            }),
        } satisfies ChangellyQuoteProviderData,
      };
    });
  }

  private async requestVariableFeePercent(
    from: string,
    to: string,
    amountFrom: string,
  ): Promise<number> {
    try {
      const [quote] = await this.client.requestQuote({ from, to, amountFrom });
      return feePercentFromPaidOutShare(Number(quote?.amountTo) / Number(quote?.amountFrom));
    } catch (error) {
      // Only the label needs it: the percent shows as unknown and the swap goes on.
      logger.warn(LOG_TAG, 'Variable quote failed, fee percent unknown', error);
      return 0;
    }
  }

  // ============================================
  // SWAP EXECUTION
  // ============================================

  async executeSwap(order: SwapOrder): Promise<SwapOrder> {
    const sendAssetId = order.quote.sendAsset.id;
    const settleAddress = order.settleAddress;
    logger.log(LOG_TAG, `executeSwap: orderId=${order.id}, sendAsset=${sendAssetId}`);

    return withCrossChainErrorHandling(
      { provider: this.name, operation: 'orderCreation' },
      async () => {
        if (!settleAddress) {
          throw new SwapProviderError({
            code: SwapProviderErrorCode.INVALID_ADDRESS,
            message: 'Settle address is required',
          });
        }

        //
        // Flow for cross-chain to Liquid:
        // 1. createTransaction - Create exchange, get deposit address
        // 2. User deposits to payinAddress (external wallet or integrated)
        // 3. Poll getStatus for transaction status updates
        // 4. Changelly sends to payoutAddress (our Liquid address)
        //
        // Status flow:
        // - new: Waiting for deposit
        // - waiting: Deposit detected, waiting for confirmations
        // - confirming: Confirming on source chain
        // - exchanging: Converting assets
        // - sending: Sending to destination
        // - finished: Complete
        // - failed/refunded/expired: Failed states

        // Map assets to Changelly IDs
        const fromChangelly = toChangellyAssetId(order.quote.sendAsset.id);
        const toChangelly = toChangellyAssetId(order.quote.receiveAsset.id);

        // Check if we have a fixed-rate quote (rateId)
        const quoteProviderData = order.quote.providerData as
          | ChangellyQuoteProviderData
          | undefined;
        const rateId = quoteProviderData?.changellyRateId;
        const quoteExpiresAt = quoteProviderData?.changellyQuoteExpiresAt;

        let depositAddress: string;
        let serviceOrderId: string;
        let expiresAt: number | undefined;
        let orderType: OrderType;

        // Determine order type: fixed-rate (with valid rateId) or variable-rate (no rateId)
        const hasFixedQuote = !!(rateId && quoteExpiresAt);

        if (hasFixedQuote) {
          // Check quote expiry before creating order
          const now = Date.now();
          if (quoteExpiresAt - now <= CHANGELLY_CONFIG.quoteExpiryBufferMs) {
            throw new SwapProviderError({
              code: SwapProviderErrorCode.CROSS_CHAIN_QUOTE_EXPIRED,
              message: 'Fixed-rate quote has expired. Please try again to get a fresh rate.',
            });
          }

          // Refund address is required for fixed orders.
          // Must be on the DEPOSIT chain (the chain funds come FROM).
          const refundAddress = order.refundAddress;
          if (!refundAddress) {
            throw new SwapProviderError({
              code: SwapProviderErrorCode.INVALID_ADDRESS,
              message: 'Refund address is required for fixed-rate Changelly orders',
            });
          }

          // When senderPaysFees, pass amountTo (settle amount) so recipient gets the exact specified amount.
          // Otherwise, pass amountFrom (deposit amount) as usual.
          const senderPaysFees = quoteProviderData?.changellySenderPaysFees === true;
          const settleAmountDecimal = quoteProviderData?.changellySettleAmount;

          const response = await this.client.createFixedOrder({
            from: fromChangelly,
            to: toChangelly,
            address: settleAddress,
            rateId,
            refundAddress,
            ...(senderPaysFees && settleAmountDecimal
              ? { amountTo: settleAmountDecimal }
              : { amountFrom: toChangellyDecimal(order.quote.sendAmount, order.quote.sendAsset) }),
          });

          depositAddress = response.payinAddress;
          serviceOrderId = response.id;
          expiresAt = new Date(response.payTill).getTime();
          orderType = OrderType.FIXED;

          logger.log(
            LOG_TAG,
            `Fixed order created: ${serviceOrderId}, payTill=${response.payTill}`,
          );
        } else {
          // A floating rate still needs a positive amountFrom — there is no open-ended order.
          if (order.quote.sendAmount <= 0) {
            throw new SwapProviderError({
              code: SwapProviderErrorCode.VALIDATION_ERROR,
              message:
                'Changelly needs a deposit amount up front — it cannot open an amount-less order',
            });
          }

          const response = await this.client.createVariableOrder({
            from: fromChangelly,
            to: toChangelly,
            address: settleAddress,
            // Refund address optional for variable orders
            ...(order.refundAddress && { refundAddress: order.refundAddress }),
            amountFrom: toChangellyDecimal(order.quote.sendAmount, order.quote.sendAsset),
          });

          depositAddress = response.payinAddress;
          serviceOrderId = response.id;
          expiresAt = undefined;
          orderType = OrderType.VARIABLE;

          logger.log(LOG_TAG, `Variable order created: ${serviceOrderId}`);
        }

        // Persist to database
        await this.persistCrossChainOrder({
          order,
          serviceOrderId,
          depositAddress,
          expiresAt,
          serviceType: ServiceType.CHANGELLY,
          orderType,
          feePercent: quoteProviderData?.feePercent ?? 0,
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
            serviceType: ServiceType.CHANGELLY,
          } satisfies ChangellyOrderProviderData,
          updatedAt: Date.now(),
        };

        return result;
      },
    );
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
    }, CHANGELLY_CONFIG.pollIntervalMs);

    this.activePolling.set(orderId, { intervalId, startedAt: Date.now() });

    // Initial fetch — must come after activePolling.set() so stopPolling()
    // can find the entry if the fetch resolves to a final state immediately
    this.fetchAndUpdateStatus(orderId);
  }

  /**
   * Fetch status from Changelly API and update database.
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
      const statusValue = await this.client.getOrderStatus(orderId);
      const dbStatus = mapChangellyStatus(statusValue);

      logger.log(LOG_TAG, `Status update for ${orderId}: ${statusValue} → ${dbStatus}`);

      // Update database
      await swapOrderStorage.updateStatus(orderId, dbStatus);

      // Stop polling if status is final
      if (isChangellyFinalStatus(statusValue)) {
        logger.log(LOG_TAG, `Order ${orderId} reached final status: ${statusValue}`);
        this.stopPolling(orderId);
      }
    } catch (error) {
      if (error instanceof ChangellyHttpError) {
        // 404 = order no longer exists on Changelly → mark as expired
        if (error.status === 404) {
          logger.warn(LOG_TAG, `Order ${orderId} not found (404), marking as expired`);
          await swapOrderStorage.updateStatus(orderId, SwapOrderStatus.EXPIRED, {
            errorMessage: SwapOrderErrorMessage.ORDER_NOT_FOUND,
          });
          this.stopPolling(orderId);
          return;
        }

        // Validation error with "Invalid id" → mark as invalid, stop polling
        if (/invalid id/i.test(error.message)) {
          logger.warn(LOG_TAG, `Order ${orderId} rejected as invalid by Changelly`);
          await swapOrderStorage.updateStatus(orderId, SwapOrderStatus.INVALID, {
            errorMessage: SwapOrderErrorMessage.ORDER_ID_REJECTED,
          });
          this.stopPolling(orderId);
          return;
        }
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
   * Resume polling for active Changelly orders from database.
   * Called on app restart to continue tracking in-progress orders.
   */
  async resumePollingForActiveOrders(): Promise<void> {
    try {
      const changellyOrders = await swapOrderStorage.getActiveOrders(undefined, {
        serviceType: ServiceType.CHANGELLY,
      });

      if (changellyOrders.length === 0) {
        logger.log(LOG_TAG, 'No active Changelly orders to resume');
        return;
      }

      logger.log(LOG_TAG, `Resuming polling for ${changellyOrders.length} active Changelly orders`);

      for (const order of changellyOrders) {
        this.startStatusPolling(order.orderId);
      }
    } catch (error) {
      logger.error(LOG_TAG, 'Error resuming polling:', error);
    }
  }
}
