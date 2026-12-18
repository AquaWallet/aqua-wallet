export { feeEstimateService } from './FeeEstimateService';
export { default as FeeEstimateService } from './FeeEstimateService';

export { TransactionPriority, type FeeRates, type MempoolFeeResponse } from './types';

export { quoteSendFee, requoteTaxi } from './quoteSendFee';
export {
  feeForRate,
  defaultSendFeeRate,
  resolveSendFeeQuote,
  withTaxiOption,
  applyFeeChoice,
  reconcileChoice,
  deriveRecipientAmount,
  feeShortfallShownAsSheet,
  sendFeeCard,
} from './sendFee';
export { FEE_RATE_UNIT } from './feeRateUnit';
export type {
  FeeChoice,
  GdkFeeEstimate,
  SendFeeOption,
  SendFeeQuote,
  SendFeeQuoteError,
  SendFeeQuoteInputs,
  TaxiWait,
} from './sendFee';

export {
  MEMPOOL_API_URL,
  BLOCKSTREAM_API_URL,
  VB_PER_KB,
  LIQUID_DEFAULT_FEE_RATE,
  BITCOIN_MIN_FEE_RATE,
  FEE_CACHE_DURATION_MS,
  FEE_REFRESH_INTERVAL_MS,
  PRIORITY_LABEL_KEYS,
  PRIORITY_BLOCK_TARGETS,
  PRIORITY_CONFIRMATION_TIME_KEYS,
} from './constants';

export * from './hooks';
