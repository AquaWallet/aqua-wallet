/**
 * Orchestrates the cross-chain receive flow (alt-USDt → L-USDt).
 *
 * An order is published as one object, so a provider switch cannot paint the new
 * provider's name over the previous one's data.
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSwap } from './useSwap';
import { CROSS_CHAIN_QUOTE_MODE } from './useCrossChainProviderSelection';
import type { ServiceType } from '../types';
import { Asset, AssetId } from '../../wallet/types';
import { useWallet } from '../../wallet/hooks/useWallet';
import { useErrorMessage } from '../../errors/useErrorMessage';
import { useAppNavigation, Routes } from '../../../navigation';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useCrossChainReceive';

export type CrossChainReceiveState = 'resolving' | 'creatingOrder' | 'showQR' | 'error';

export interface CrossChainReceiveOrder {
  serviceType: ServiceType;
  depositAddress: string;
  orderId: string;
  feePercent: number;
  minAmount: number;
  maxAmount: number;
  networkFee: number;
  expiresAt: number | undefined;
}

export interface UseCrossChainReceiveParams {
  /** Alt-USDt asset (e.g., USDT_ETH) */
  asset: Asset;
  amount?: number;
  /** While undefined the hook holds in 'resolving'. */
  serviceType?: ServiceType;
  limits?: { minAmount: number; maxAmount: number };
}

export interface UseCrossChainReceiveResult {
  state: CrossChainReceiveState;
  /** Null until the order exists — every field of it is only meaningful together. */
  order: CrossChainReceiveOrder | null;
  /** Empty when the failure carries no localized message of its own. */
  errorMessage: string;
  /** Raw technical detail (e.g. provider API message) for the current error, when available. */
  errorDetail: string | undefined;
  retry: () => void;
}

export function useCrossChainReceive({
  asset,
  amount,
  serviceType: selectedServiceType,
  limits,
}: UseCrossChainReceiveParams): UseCrossChainReceiveResult {
  const navigation = useAppNavigation();
  const limitsMin = limits?.minAmount;
  const limitsMax = limits?.maxAmount;
  const { getReceiveAddress } = useWallet();
  const {
    getQuote,
    createOrder,
    executeSwap,
    updatePendingOrder,
    resolveCrossChainProvider,
    discardCrossChainOrder,
  } = useSwap();
  const { formatError, formatErrorDetail } = useErrorMessage();

  const [flowState, setFlowState] = useState<CrossChainReceiveState>('resolving');
  const [order, setOrder] = useState<CrossChainReceiveOrder | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [errorDetail, setErrorDetail] = useState<string | undefined>(undefined);
  const [retryCount, setRetryCount] = useState(0);

  // SwapService holds one resolved cross-chain provider, so overlapping runs would
  // re-point it under each other. Chaining keeps each run on the provider it resolved.
  const runQueue = useRef<Promise<void>>(Promise.resolve());

  const receiveAsset = useMemo(() => Asset.fromId(AssetId.USDT_LIQUID), []);

  useEffect(() => {
    if (!selectedServiceType) {
      // The caller decides whether this means "still checking" or "nothing available".
      setFlowState('resolving');
      return;
    }

    let cancelled = false;

    const runFlow = async () => {
      if (cancelled) return;

      setOrder(null);
      setErrorMessage('');
      setErrorDetail(undefined);
      setFlowState('creatingOrder');

      try {
        logger.log(LOG_TAG, `Creating receive order with ${selectedServiceType}`);
        const providerInfo = await resolveCrossChainProvider(selectedServiceType);
        if (cancelled) return;

        // Changelly rejects an order without a positive amountFrom.
        if (providerInfo.needsAmountForReceive && !amount) {
          if (limitsMin === undefined || limitsMax === undefined) {
            logger.error(LOG_TAG, 'No provider range available for the amount step');
            setFlowState('error');
            return;
          }

          // Leaving 'creatingOrder' would strand a skeleton if navigation never lands.
          setFlowState('resolving');
          navigation.replace(Routes.RECEIVE_AMOUNT, {
            assetId: asset.id,
            minAmount: limitsMin,
            maxAmount: limitsMax,
            isAmountCompulsory: true,
          });
          return;
        }

        const settleResult = await getReceiveAddress(AssetId.USDT_LIQUID);
        if (cancelled) return;
        if (!settleResult?.address) {
          throw new Error('Failed to get Liquid USDT settle address');
        }

        const quote = await getQuote({
          sendAsset: asset,
          receiveAsset,
          sendAmount: amount ?? 0,
          mode: CROSS_CHAIN_QUOTE_MODE.receive,
        });
        if (cancelled) return;

        const pendingOrder = await createOrder(quote);
        if (cancelled) return;

        updatePendingOrder({ settleAddress: settleResult.address });

        const executedOrder = await executeSwap(pendingOrder.id);
        if (cancelled) {
          await discardCrossChainOrder(executedOrder, selectedServiceType);
          return;
        }

        if (!executedOrder.depositAddress) {
          await discardCrossChainOrder(executedOrder, selectedServiceType);
          throw new Error('No deposit address received from provider');
        }

        setOrder({
          serviceType: selectedServiceType,
          depositAddress: executedOrder.depositAddress,
          orderId: executedOrder.serviceOrderId || executedOrder.id,
          feePercent: (quote.providerData?.feePercent as number) ?? 0,
          minAmount: quote.minAmount,
          maxAmount: quote.maxAmount,
          networkFee:
            executedOrder.quote?.networkFee ??
            (executedOrder.providerData?.settleCoinNetworkFee as number) ??
            0,
          expiresAt: executedOrder.expiresAt,
        });
        setFlowState('showQR');

        logger.log(LOG_TAG, 'Order created successfully', {
          serviceType: selectedServiceType,
          serviceOrderId: executedOrder.serviceOrderId,
        });
      } catch (error) {
        if (cancelled) return;
        logger.error(LOG_TAG, 'Flow failed', error);

        setErrorMessage(formatError(error));
        setErrorDetail(formatErrorDetail(error));
        setFlowState('error');
      }
    };

    // Keep the chain resolvable: a rejection here would skip every later run.
    runQueue.current = runQueue.current.then(runFlow).catch(error => {
      logger.error(LOG_TAG, 'Receive flow queue broke', error);
    });

    return () => {
      cancelled = true;
    };
  }, [
    selectedServiceType,
    amount,
    limitsMin,
    limitsMax,
    retryCount,
    asset,
    receiveAsset,
    navigation,
    resolveCrossChainProvider,
    getQuote,
    createOrder,
    executeSwap,
    updatePendingOrder,
    discardCrossChainOrder,
    getReceiveAddress,
    formatError,
    formatErrorDetail,
  ]);

  const retry = useCallback(() => {
    setOrder(null);
    setErrorMessage('');
    setErrorDetail(undefined);
    setRetryCount(prev => prev + 1);
  }, []);

  return {
    state: flowState,
    order,
    errorMessage,
    errorDetail,
    retry,
  };
}
