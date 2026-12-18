import type {
  SwapQuote,
  SwapOrder,
  SwapType,
  GetQuoteParams,
  ServiceType,
  OrderType,
} from '../types';
import { SwapOrderStatus, ServiceFeeType } from '../types';
import { swapOrderStorage } from '../SwapOrderStorage';
import { appService } from '../../appService';
import { logger } from '../../../utils/logger';

/**
 * Why a provider is or isn't usable. `blocked` is the provider answering "no" (a region
 * restriction); `unknown` is us failing to ask it.
 */
export type ProviderAvailability = 'allowed' | 'blocked' | 'unknown';

/**
 * Common contract implemented by all swap providers (SideSwap, Boltz, SideShift, Changelly).
 * The optional members are provider-specific:
 *
 * - Only SideSwap implements `createOrder` (starting the swap/peg before `executeSwap` does
 *   coin selection and signing)
 * - SideSwap and Boltz both implement `connect`/`disconnect` (each for its own WebSocket —
 *   swap/peg-status updates for SideSwap, submarine-swap status for Boltz)
 * - Only SideShift/Changelly set `needsAmountForReceive`
 */
export interface SwapProviderInterface {
  /** Also used as the {{provider}} placeholder in user-facing quote/order-failure messages for cross-chain providers */
  readonly name: string;

  getQuote(params: GetQuoteParams): Promise<SwapQuote>;

  /**
   * Create an order from a quote (optional). If implemented, SwapService calls this during
   * order creation, before `executeSwap`; providers that don't need this step omit it.
   */
  createOrder?(quote: SwapQuote): Promise<SwapOrder>;

  executeSwap(order: SwapOrder): Promise<SwapOrder>;

  supportsSwapType(type: SwapType): boolean;

  /**
   * Whether this provider requires an amount before creating a receive order.
   * If true, the receive flow must collect an amount before calling executeSwap.
   */
  readonly needsAmountForReceive?: boolean;

  /**
   * Must not reject. `unknown` is not a synonym for `blocked`: a caller that cannot reach the
   * provider must be able to say so rather than reporting it as refused.
   */
  checkAvailability(): Promise<ProviderAvailability>;

  isReady(): boolean;

  connect?(): Promise<void>;

  disconnect?(): Promise<void>;
}

export interface CrossChainSwapProvider extends SwapProviderInterface {
  /** Drops local tracking only; the remote order cannot be cancelled. */
  discardOrder(order: SwapOrder): Promise<void>;
}

export abstract class BaseSwapProvider implements SwapProviderInterface {
  abstract readonly name: string;
  protected ready: boolean = false;

  abstract getQuote(params: GetQuoteParams): Promise<SwapQuote>;
  abstract executeSwap(order: SwapOrder): Promise<SwapOrder>;
  abstract supportsSwapType(type: SwapType): boolean;

  isReady(): boolean {
    return this.ready;
  }

  async checkAvailability(): Promise<ProviderAvailability> {
    return 'allowed';
  }

  protected generateQuoteId(): string {
    return `quote_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  protected generateOrderId(): string {
    return `order_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  protected async persistCrossChainOrder(params: {
    order: SwapOrder;
    serviceOrderId: string;
    depositAddress: string;
    /** Omitted for order types the provider never gives a deadline for (Changelly float). */
    expiresAt?: number;
    serviceType: ServiceType;
    orderType: OrderType;
    feePercent: number;
  }): Promise<void> {
    try {
      const currentWallet = appService.getCurrentWallet();
      if (!currentWallet) {
        throw new Error('No active wallet - cannot persist swap order');
      }
      const walletId = currentWallet.id;
      await swapOrderStorage.save({
        orderId: params.serviceOrderId,
        walletId,
        fromAsset: params.order.quote.sendAsset.id,
        toAsset: params.order.quote.receiveAsset.id,
        depositAddress: params.depositAddress,
        settleAddress: params.order.settleAddress ?? '',
        depositAmount: String(params.order.quote.sendAmount),
        settleAmount: String(params.order.quote.receiveAmount),
        serviceFeeType: ServiceFeeType.PERCENTAGE,
        serviceFeeValue: String(params.feePercent),
        status: SwapOrderStatus.WAITING,
        serviceType: params.serviceType,
        swapType: params.order.quote.type,
        orderType: params.orderType,
        expiresAt: params.expiresAt !== undefined ? new Date(params.expiresAt) : undefined,
      });
      logger.log(this.name, `Order persisted: ${params.serviceOrderId}`);
    } catch (error) {
      logger.error(this.name, 'Failed to persist order:', error);
      throw error;
    }
  }

  protected async deleteCrossChainOrder(serviceOrderId: string): Promise<void> {
    await swapOrderStorage.delete(serviceOrderId);
    logger.log(this.name, `Order discarded: ${serviceOrderId}`);
  }
}
