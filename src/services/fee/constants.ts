import { TransactionPriority } from './types';
import type { TranslationKey } from '../../i18n';

export const MEMPOOL_API_URL = 'https://mempool.space/api/v1/fees/recommended';

/** Virtual bytes per kilobyte (for sat/kB to Sat/vB conversion) */
export const VB_PER_KB = 1000;

/** Default Liquid fee rate in Sat/vB */
export const LIQUID_DEFAULT_FEE_RATE = 0.1;

/**
 * Estimated L-BTC network fee for a typical Liquid send, shown when GDK cannot
 * produce a real estimate (zero L-BTC balance or GDK error).
 */
export const ESTIMATED_LIQUID_SEND_NETWORK_FEE = 44;

/** Typical BTC send (1 P2WPKH input, 2 outputs); prices a shortfall GDK could not size. */
export const ESTIMATED_BITCOIN_SEND_VSIZE = 141;

/** Minimum Bitcoin fee rate in Sat/vB */
export const BITCOIN_MIN_FEE_RATE = 1.0;

export const FEE_CACHE_DURATION_MS = 15_000;

export const FEE_REFRESH_INTERVAL_MS = 60_000;

export const FEE_API_TIMEOUT_MS = 10_000;

export const PRIORITY_LABEL_KEYS: Record<TransactionPriority, TranslationKey> = {
  [TransactionPriority.ECONOMY]: 'feeOptionEconomy',
  [TransactionPriority.STANDARD]: 'feeOptionStandard',
  [TransactionPriority.PRIORITY]: 'commonFeeratePriority',
};

/**
 * Block targets for each priority level
 * Used for Blockstream API which returns fee rates by block target
 */
export const PRIORITY_BLOCK_TARGETS: Record<TransactionPriority, string> = {
  [TransactionPriority.ECONOMY]: '6',
  [TransactionPriority.STANDARD]: '3',
  [TransactionPriority.PRIORITY]: '1',
};

/** ~1 week of blocks: Blockstream's cheapest estimate, standing in for mempool's minimumFee. */
export const MINIMUM_FEE_BLOCK_TARGET = '1008';

/** Matches the block target each tier's rate is fetched for: 1, 3 and 6 blocks. */
export const PRIORITY_CONFIRMATION_TIME_KEYS: Record<TransactionPriority, TranslationKey> = {
  [TransactionPriority.ECONOMY]: 'feeConfirmationTimeOneHour',
  [TransactionPriority.STANDARD]: 'feeConfirmationTimeThirtyMinutes',
  [TransactionPriority.PRIORITY]: 'feeConfirmationTimeTenMinutes',
};
