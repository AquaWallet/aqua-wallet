import { useState, useEffect, useCallback, useMemo } from 'react';
import { swapService } from '../SwapService';
import type { CrossChainProviderLimits } from '../SwapService';
import type { ProviderAvailability } from '../providers/SwapProviderInterface';
import type { ApprovedLnSubmarineExecution } from '../providers/LightningSwapProvider';
import { LnSwapKind } from '../lightning/LnSwapTypes';
import {
  SwapQuote,
  SwapOrder,
  SwapType,
  SwapFlowState,
  ServiceType,
  SwapValidationResult,
  GetQuoteParams,
  CrossChainQuoteMode,
  ValidateSwapParams,
} from '../types';
import type { PegStatusResult } from '../../database/models/SwapOrder';
import { Asset, AssetId } from '../../wallet/types';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'useSwap';

export interface ConsolidatedPegStatus {
  state: 'InsufficientAmount' | 'Detected' | 'Processing' | 'Done';
  detectedConfs: number;
  totalConfs: number;
  payoutTxid?: string;
}

export interface LightningSwapResult {
  order: SwapOrder;
  invoice?: string;
  boltzId?: string;
}

export interface UseSwapResult {
  // State
  status: SwapFlowState;
  currentQuote: SwapQuote | null;
  pendingOrder: SwapOrder | null;
  isLoading: boolean;
  isSwapInProgress: boolean;

  // Swap pair management
  canSwap: (from: Asset, to: Asset) => boolean;
  getSwapPairsFor: (asset: Asset) => Asset[];
  getSwapType: (from: Asset, to: Asset) => SwapType | null;
  getSwappableAssets: () => Asset[];

  // SideSwap `assets` registry (Swap tab gating)
  sideSwapAssetIds: Set<string> | null;
  loadSideSwapAssets: () => void;

  // Quote operations
  getQuote: (params: GetQuoteParams) => Promise<SwapQuote>;
  clearQuote: () => void;

  validateSwapOrder: (params: ValidateSwapParams) => SwapValidationResult;

  // Order operations
  createOrder: (quote: SwapQuote) => Promise<SwapOrder>;
  executeSwap: (orderId: string) => Promise<SwapOrder>;
  updatePendingOrder: (updates: Partial<SwapOrder>) => void;
  clearOrder: () => void;

  discardCrossChainOrder: (order: SwapOrder, serviceType: ServiceType) => Promise<void>;

  // Peg status (for peg-in/peg-out operations)
  getPegStatus: (orderId: string, isPegIn: boolean) => Promise<PegStatusResult>;
  isPegComplete: (status: PegStatusResult) => boolean;
  getConsolidatedPegStatus: (status: PegStatusResult) => ConsolidatedPegStatus | null;

  // Lightning convenience methods
  /**
   * Create a submarine swap (L-BTC → Lightning)
   * User sends L-BTC to a lockup address, the provider pays the Lightning invoice.
   *
   * @param execution - Invoice to pay and the fees the user approved
   * @param amount - Amount in satoshis
   * @returns Order with swap details
   */
  createSubmarineSwap: (
    execution: ApprovedLnSubmarineExecution,
    amount: number,
  ) => Promise<LightningSwapResult>;

  /**
   * Create a reverse swap (Lightning → L-BTC)
   * User pays a Lightning invoice, receives L-BTC.
   *
   * @param amount - Amount in satoshis
   * @returns Order with Lightning invoice to pay
   */
  createReverseSwap: (amount: number) => Promise<LightningSwapResult>;

  /**
   * Whether a Lightning direction is usable right now. Asked per direction
   * because send and receive are configured separately.
   */
  getLightningAvailability: (kind: LnSwapKind) => Promise<ProviderAvailability>;

  getSideShiftAvailability: () => Promise<ProviderAvailability>;

  // Cross-chain provider resolution
  /**
   * Checks SideShift geo-availability; Changelly is always included.
   */
  getAvailableCrossChainProviders: () => Promise<
    {
      serviceType: ServiceType;
      name: string;
      description: string;
    }[]
  >;

  /**
   * Fetch min/max limits and fee for a specific cross-chain provider without
   * mutating the resolved-provider singleton (used by the provider selector).
   */
  getCrossChainProviderLimits: (
    serviceType: ServiceType,
    sendAsset: Asset,
    receiveAsset: Asset,
    mode: CrossChainQuoteMode,
  ) => Promise<CrossChainProviderLimits>;

  /**
   * Must be called before getQuote/executeSwap for CROSS_CHAIN_SWAP type.
   *
   * @param serviceType - The provider to use
   */
  resolveCrossChainProvider: (serviceType: ServiceType) => Promise<{
    serviceType: ServiceType;
    needsAmountForReceive: boolean;
  }>;

  /**
   * Auto-resolve cross-chain provider (SideShift preferred, Changelly fallback).
   * Used by the receive flow where user doesn't choose the provider.
   */
  resolveCrossChainProviderAuto: () => Promise<{
    serviceType: ServiceType;
    needsAmountForReceive: boolean;
  }>;
}

export function useSwap(): UseSwapResult {
  const [status, setStatus] = useState<SwapFlowState>(swapService.getStatus());
  const [currentQuote, setCurrentQuote] = useState<SwapQuote | null>(swapService.getCurrentQuote());
  const [pendingOrder, setPendingOrder] = useState<SwapOrder | null>(swapService.getPendingOrder());
  // SideSwap `assets` registry ids; null until loaded via loadSideSwapAssets().
  const [sideSwapAssetIds, setSideSwapAssetIds] = useState<Set<string> | null>(null);

  useEffect(() => {
    const handleStatusChange = (newStatus: SwapFlowState) => {
      setStatus(newStatus);
    };

    const handleQuoteUpdate = (quote: SwapQuote) => {
      setCurrentQuote(quote);
    };

    const handleOrderUpdate = (order: SwapOrder | null) => {
      setPendingOrder(order);
    };

    swapService.on('statusChanged', handleStatusChange);
    swapService.on('quoteUpdated', handleQuoteUpdate);
    swapService.on('orderUpdated', handleOrderUpdate);

    return () => {
      swapService.off('statusChanged', handleStatusChange);
      swapService.off('quoteUpdated', handleQuoteUpdate);
      swapService.off('orderUpdated', handleOrderUpdate);
    };
  }, []);

  const canSwap = useCallback((from: Asset, to: Asset) => swapService.canSwap(from, to), []);

  const getSwapPairsFor = useCallback((asset: Asset) => swapService.getSwapPairsFor(asset), []);

  const getSwapType = useCallback(
    (from: Asset, to: Asset) => swapService.getSwapType(from, to),
    [],
  );

  const getSwappableAssets = useCallback(() => swapService.getSwappableAssets(), []);

  // Load the SideSwap `assets` registry (cached at the service layer, so safe to call on
  // every mount). Only consumers that gate on the registry (SwapTab) need to call it.
  const loadSideSwapAssets = useCallback(() => {
    swapService
      .getSideSwapAssetIds()
      .then(setSideSwapAssetIds)
      .catch((error: unknown) => logger.warn(LOG_TAG, 'Failed to load SideSwap assets', error));
  }, []);

  const getQuote = useCallback((params: GetQuoteParams) => swapService.getQuote(params), []);

  const clearQuote = useCallback(() => swapService.clearQuote(), []);

  const validateSwapOrder = useCallback(
    (params: ValidateSwapParams) => swapService.validateSwapOrder(params),
    [],
  );

  const createOrder = useCallback((quote: SwapQuote) => swapService.createOrder(quote), []);

  const executeSwap = useCallback((orderId: string) => swapService.executeSwap(orderId), []);

  const updatePendingOrder = useCallback(
    (updates: Partial<SwapOrder>) => swapService.updateOrder(updates),
    [],
  );

  const clearOrder = useCallback(() => swapService.clearOrder(), []);

  const discardCrossChainOrder = useCallback(
    (order: SwapOrder, serviceType: ServiceType) =>
      swapService.discardCrossChainOrder(order, serviceType),
    [],
  );

  const getPegStatus = useCallback(
    (orderId: string, isPegIn: boolean) => swapService.getPegStatus(orderId, isPegIn),
    [],
  );

  const isPegComplete = useCallback(
    (pegStatus: PegStatusResult) => swapService.isPegComplete(pegStatus),
    [],
  );

  const getConsolidatedPegStatus = useCallback(
    (pegStatus: PegStatusResult) => swapService.getConsolidatedPegStatus(pegStatus),
    [],
  );

  const isLoading = useMemo(() => {
    return [
      SwapFlowState.FETCHING_QUOTE,
      SwapFlowState.EXECUTING,
      SwapFlowState.BROADCASTING,
    ].includes(status);
  }, [status]);

  const isSwapInProgress = useMemo(() => {
    return swapService.isSwapInProgress();
  }, [status]);

  const createSubmarineSwap = useCallback(
    async (
      execution: ApprovedLnSubmarineExecution,
      amount: number,
    ): Promise<LightningSwapResult> => {
      logger.log(LOG_TAG, 'Creating submarine swap', { amount });

      const order = await swapService.createSubmarineSwap(execution, amount);

      return {
        order,
        boltzId: order.serviceOrderId,
      };
    },
    [],
  );

  const createReverseSwap = useCallback(async (amount: number): Promise<LightningSwapResult> => {
    logger.log(LOG_TAG, 'Creating reverse swap', { amount });

    const quote = await swapService.getQuote({
      sendAsset: Asset.fromId(AssetId.LIGHTNING),
      receiveAsset: Asset.fromId(AssetId.LBTC),
      sendAmount: amount,
    });

    const order = await swapService.createOrder(quote);

    const invoiceFromOrder = order.providerData?.invoice as string | undefined;

    return {
      order,
      invoice: invoiceFromOrder,
      boltzId: order.serviceOrderId,
    };
  }, []);

  const getLightningAvailability = useCallback(
    (kind: LnSwapKind) => swapService.getLightningAvailability(kind),
    [],
  );

  const getSideShiftAvailability = useCallback(() => swapService.getSideShiftAvailability(), []);

  const getAvailableCrossChainProviders = useCallback(
    () => swapService.getAvailableCrossChainProviders(),
    [],
  );

  const getCrossChainProviderLimits = useCallback(
    (serviceType: ServiceType, sendAsset: Asset, receiveAsset: Asset, mode: CrossChainQuoteMode) =>
      swapService.getCrossChainProviderLimits(serviceType, sendAsset, receiveAsset, mode),
    [],
  );

  const resolveCrossChainProvider = useCallback(
    (serviceType: ServiceType) => swapService.resolveCrossChainProvider(serviceType),
    [],
  );

  const resolveCrossChainProviderAuto = useCallback(
    () => swapService.resolveCrossChainProviderAuto(),
    [],
  );

  return {
    status,
    currentQuote,
    pendingOrder,
    isLoading,
    isSwapInProgress,

    canSwap,
    getSwapPairsFor,
    getSwapType,
    getSwappableAssets,

    sideSwapAssetIds,
    loadSideSwapAssets,

    getQuote,
    clearQuote,

    validateSwapOrder,

    createOrder,
    executeSwap,
    updatePendingOrder,
    clearOrder,
    discardCrossChainOrder,

    getPegStatus,
    isPegComplete,
    getConsolidatedPegStatus,

    createSubmarineSwap,
    createReverseSwap,

    getLightningAvailability,
    getSideShiftAvailability,
    getAvailableCrossChainProviders,
    getCrossChainProviderLimits,
    resolveCrossChainProvider,
    resolveCrossChainProviderAuto,
  };
}
