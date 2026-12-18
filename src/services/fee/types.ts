export enum TransactionPriority {
  ECONOMY = 'economy',
  STANDARD = 'standard',
  PRIORITY = 'priority',
}

/**
 * Fee rates by priority (Sat/vB)
 */
export interface FeeRates {
  [TransactionPriority.ECONOMY]: number;
  [TransactionPriority.STANDARD]: number;
  [TransactionPriority.PRIORITY]: number;
  /** Floor for a custom rate. */
  minimum: number;
}

/**
 * Mempool.space API response
 * https://mempool.space/api/v1/fees/recommended
 */
export interface MempoolFeeResponse {
  /** ~1 block */
  fastestFee: number;
  /** ~3 blocks */
  halfHourFee: number;
  /** ~6 blocks */
  hourFee: number;
  economyFee: number;
  minimumFee: number;
}
