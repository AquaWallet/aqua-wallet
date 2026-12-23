/**
 * Orchestrates the cross-chain send flow (L-USDt → alt-USDt). Mirrors useCrossChainReceive
 * but for the reverse direction.
 *
 * Flow:
 * 1. Resolve provider (SideShift or Changelly) based on explicit selection or auto-resolution
 * 2. Get L-USDt refund address (our Liquid address for failed swaps)
 * 3. Get fixed-rate quote (locks the rate), then check the deposit against the spendable
 *    balance and provider limits
 * 4. Create order with settle address (recipient's external chain address)
 * 5. Execute swap → returns deposit address
 * 6. Caller prices the fee against the deposit address (useSendFee) and sends L-USDt there
 *    via GDK, or via SideSwap Taxi when the fee is paid in USDt
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import { useSwap } from './useSwap';
import { CROSS_CHAIN_QUOTE_MODE } from './useCrossChainProviderSelection';
import { ServiceType, type SwapQuote } from '../types';
import { SwapProviderError, SwapProviderErrorCode } from '../errors';
import { Asset, AssetId } from '../../wallet/types';
import { useWallet } from '../../wallet/hooks/useWallet';
import { walletService } from '../../wallet/WalletService';
import { validationService } from '../../validation/ValidationService';
import { useErrorMessage } from '../../errors/useErrorMessage';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useCrossChainSend';

/** False when only the balance is short of the deposit; throws for every other problem. */
function isDepositAffordable(quote: SwapQuote): boolean {
  const balance = walletService.getBalance(AssetId.USDT_LIQUID)?.spendable;
  const check = validationService.validateAmount({
    amount: quote.sendAmount,
    balance: balance ?? 0,
    min: quote.minAmount,
    max: quote.maxAmount,
  });
  if (check.ok) return true;
  switch (check.reason) {
    case 'empty':
      throw new SwapProviderError({
        code: SwapProviderErrorCode.VALIDATION_ERROR,
        message: 'Quote has no deposit amount',
      });
    case 'insufficientFunds':
      if (balance === undefined) {
        throw new SwapProviderError({
          code: SwapProviderErrorCode.SWAP_INSUFFICIENT_FUNDS,
          message: 'L-USDt balance not loaded',
        });
      }
      return false;
    case 'belowMinimum':
      throw new SwapProviderError({
        code: SwapProviderErrorCode.BELOW_MINIMUM,
        message: 'Deposit below provider minimum',
        asset: quote.sendAsset,
        minAmount: check.limit,
      });
    case 'aboveMaximum':
      throw new SwapProviderError({
        code: SwapProviderErrorCode.ABOVE_MAXIMUM,
        message: 'Deposit above provider maximum',
        asset: quote.sendAsset,
        maxAmount: check.limit,
      });
  }
}

export type CrossChainSendState =
  | 'resolving'
  | 'creatingOrder'
  | 'ready'
  | 'insufficientFunds'
  | 'error';

export interface UseCrossChainSendParams {
  /** Alt-USDt asset, e.g. USDT_ETH */
  deliverAsset: Asset;
  /** Amount to send in L-USDt smallest unit */
  amount: number;
  /** Recipient's external chain address */
  recipientAddress: string;
  /** Explicitly selected cross-chain provider */
  serviceType?: ServiceType;
}

export interface UseCrossChainSendResult {
  state: CrossChainSendState;
  /** Provider's Liquid address — send L-USDt here */
  depositAddress: string;
  /** Exact L-USDt amount to send (from fixed-rate order) */
  depositAmount: number;
  /** What recipient gets on the external chain (after fees) */
  receiveAmount: number;
  /** Total fee deduction (smallest unit) */
  serviceFee: number;
  networkFee: number;
  feePercent: number;
  /** Which provider was resolved */
  serviceType: ServiceType | null;
  orderId: string;
  /** Order expiration timestamp (Unix ms) */
  expiresAt: number | undefined;
  /** Error message if state is 'error' */
  errorMessage: string;
  retry: () => void;
}

export function useCrossChainSend({
  deliverAsset,
  amount,
  recipientAddress,
  serviceType: serviceTypeProp,
}: UseCrossChainSendParams): UseCrossChainSendResult {
  const { getReceiveAddress } = useWallet();
  const {
    getQuote,
    createOrder,
    executeSwap,
    updatePendingOrder,
    resolveCrossChainProvider,
    resolveCrossChainProviderAuto,
  } = useSwap();
  const { formatErrorWithDetail } = useErrorMessage();

  // State
  const [flowState, setFlowState] = useState<CrossChainSendState>('resolving');
  const [depositAddress, setDepositAddress] = useState('');
  const [depositAmount, setDepositAmount] = useState(0);
  const [receiveAmount, setReceiveAmount] = useState(0);
  const [serviceFee, setServiceFee] = useState(0);
  const [networkFee, setNetworkFee] = useState(0);
  const [feePercent, setFeePercent] = useState(0);
  const [serviceType, setServiceType] = useState<ServiceType | null>(null);
  const [orderId, setOrderId] = useState('');
  const [expiresAt, setExpiresAt] = useState<number | undefined>(undefined);
  const [errorMessage, setErrorMessage] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  const sendAsset = useMemo(() => Asset.fromId(AssetId.USDT_LIQUID), []);

  useEffect(() => {
    let cancelled = false;

    const runFlow = async () => {
      setFlowState('resolving');
      setErrorMessage('');

      try {
        logger.log(LOG_TAG, 'Resolving cross-chain provider', { serviceType: serviceTypeProp });
        const providerInfo = serviceTypeProp
          ? await resolveCrossChainProvider(serviceTypeProp)
          : await resolveCrossChainProviderAuto();
        if (cancelled) return;

        setServiceType(providerInfo.serviceType);
        setFlowState('creatingOrder');

        const refundResult = await getReceiveAddress(AssetId.USDT_LIQUID);
        if (cancelled) return;
        if (!refundResult?.address) {
          throw new Error('Failed to get Liquid USDT refund address');
        }

        logger.log(LOG_TAG, 'Getting quote', {
          from: sendAsset.id,
          to: deliverAsset.id,
          amount,
        });
        const quote = await getQuote({
          sendAsset,
          receiveAsset: deliverAsset,
          sendAmount: amount,
          senderPaysFees: true, // amount = what recipient should receive; deposit is higher
          mode: CROSS_CHAIN_QUOTE_MODE.send,
        });
        if (cancelled) return;

        setFeePercent((quote.providerData?.feePercent as number) ?? 0);
        if (!isDepositAffordable(quote)) {
          logger.warn(LOG_TAG, 'Deposit exceeds spendable L-USDt balance');
          setFlowState('insufficientFunds');
          return;
        }

        const order = await createOrder(quote);
        if (cancelled) return;

        updatePendingOrder({
          settleAddress: recipientAddress,
          refundAddress: refundResult.address,
        });

        const executedOrder = await executeSwap(order.id);
        if (cancelled) return;

        if (!executedOrder.depositAddress) {
          throw new Error('No deposit address received from provider');
        }

        setDepositAddress(executedOrder.depositAddress);
        setDepositAmount(quote.sendAmount);
        setReceiveAmount(quote.receiveAmount);
        setServiceFee(quote.serviceFee);
        setNetworkFee(quote.networkFee);
        setOrderId(executedOrder.serviceOrderId || executedOrder.id);
        setExpiresAt(executedOrder.expiresAt);
        setFlowState('ready');

        logger.log(LOG_TAG, 'Order created successfully', {
          depositAmount: quote.sendAmount,
          receiveAmount: quote.receiveAmount,
          serviceOrderId: executedOrder.serviceOrderId,
        });
      } catch (error) {
        if (cancelled) return;
        logger.error(LOG_TAG, 'Flow failed', error);

        setErrorMessage(formatErrorWithDetail(error));
        setFlowState('error');
      }
    };

    runFlow();

    return () => {
      cancelled = true;
    };
  }, [
    amount,
    retryCount,
    deliverAsset,
    recipientAddress,
    sendAsset,
    serviceTypeProp,
    resolveCrossChainProvider,
    resolveCrossChainProviderAuto,
    getQuote,
    createOrder,
    executeSwap,
    updatePendingOrder,
    getReceiveAddress,
    formatErrorWithDetail,
  ]);

  const retry = useCallback(() => {
    setDepositAddress('');
    setDepositAmount(0);
    setReceiveAmount(0);
    setServiceFee(0);
    setNetworkFee(0);
    setFeePercent(0);
    setOrderId('');
    setErrorMessage('');
    setRetryCount(prev => prev + 1);
  }, []);

  return {
    state: flowState,
    depositAddress,
    depositAmount,
    receiveAmount,
    serviceFee,
    networkFee,
    feePercent,
    serviceType,
    orderId,
    expiresAt,
    errorMessage,
    retry,
  };
}
