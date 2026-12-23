export { swapService, default } from './SwapService';
export {
  canSwap,
  getSwapPairsFor,
  getSwapType,
  isPegOrder,
  getSwappableAssets,
} from './SwapService';

export {
  SwapType,
  SwapFlowState,
  SwapOrderStatus,
  ServiceType,
  OrderType,
  ServiceFeeType,
  SWAP_PAIRS,
  getSwapAssetLiquidId,
  isHiddenSwapAsset,
  isMarketOnlySwapPair,
  isBtcLusdtShiftPair,
  isSwapAssetVisible,
  getDefaultSwapPair,
  getDefaultSwapReceive,
  HIDDEN_SWAP_ASSETS,
} from './types';
export {
  SwapProviderError,
  SwapProviderErrorCode,
  classifyPegError,
  classifyAtomicSwapError,
  classifyCrossChainError,
  classifyLightningSwapError,
  withCrossChainErrorHandling,
} from './errors';
export type {
  SwapQuote,
  DepositTxFee,
  SwapOrder,
  SwapValidationResult,
  SwapValidationError,
  GetQuoteParams,
  ValidateSwapParams,
} from './types';

export { swapOrderStorage, ACTIVE_STATUSES, TERMINAL_STATUSES } from './SwapOrderStorage';
export type { SwapOrderInput, SwapOrderUpdateInput } from './SwapOrderStorage';

export {
  getStatusLabel,
  getStatusColor,
  getServiceDisplayName,
  getOrderProviderName,
  getSwapTypeLabel,
  truncateString,
  truncateOrderId,
} from './swapOrderUtils';

// Swap Limits
export {
  calculateSwapLimits,
  calculatePegFees,
  getPegBitcoinFeeRate,
  NO_MAX_AMOUNT_FALLBACK,
} from './swapLimits';
export type { SwapLimits, PegFeeBreakdown } from './swapLimits';

export { computeSwapReceiveAmount, priceStreamMatchesPair } from './receiveAmount';
export type { ComputeSwapReceiveAmountParams } from './receiveAmount';

// Swap Warnings (advisory, non-blocking)
export { hasInsufficientPegLiquidity } from './swapWarnings';
export {
  buildCrossChainSendFees,
  buildSwapFeeBreakdown,
  swapFeeBreakdownFromOrder,
  crossChainSendFeesFromOrder,
} from './swapFeeBreakdown';
export type {
  CrossChainSendFeeKind,
  SwapFeeBreakdown,
  SwapFeeComponent,
  SwapFeeDualAmount,
  SwapFeeKind,
  SwapFeePairPresentation,
  SwapFeeSource,
} from './swapFeeBreakdown';

// SideSwap (for advanced use cases)
export * from './sideswap';

// Boltz (for advanced use cases)
export * from './lightning';

// SideShift (for advanced use cases)
export * from './sideshift';

// Providers (for advanced use cases)
export type { SwapProviderInterface, ApprovedLnSubmarineExecution } from './providers';

export * from './hooks';
