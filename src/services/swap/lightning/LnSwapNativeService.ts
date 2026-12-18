/**
 * Lightning swap native service
 *
 * Provides native operations for Lightning swaps using the boltz-rust UniFFI library.
 * This is the only supported path - native module is required on all platforms.
 *
 * Key capabilities:
 * - Full swap lifecycle management (create, claim, refund)
 * - Cooperative (MuSig2) and non-cooperative signing
 * - Key derivation from mnemonic (each swap uses a fresh random mnemonic)
 * - Swap serialization/restoration
 */

import NativeBoltzUniffi from './NativeBoltzUniffi';
import type {
  LnSwapNetwork,
  LnSwapDirection,
  BoltzUniffiKeyPair,
  BoltzUniffiPreimage,
  SubmarineSwapResult,
  ReverseSwapResult,
  RestoredSwapInfo,
  SwapInfo,
} from './NativeBoltzUniffi';
import { logger } from '../../../utils/logger';
import {
  LnSwapSignError,
  LnSwapBroadcastError,
  LnSwapLockupNotFoundError,
  LnSwapLockupRejectedError,
} from './lnSwapNativeErrors';
import { errorMessage } from '../../errors/errorMessage';

/** The mock module's message when the native library is missing entirely. */
const NATIVE_MISSING = 'Native module not available';

/**
 * A failure here happened while building the transaction: nothing was sent, so
 * the caller may sign again - including down a different path.
 */
async function signing<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw lockupError(error) ?? new LnSwapSignError(errorMessage(error), { cause: error });
  }
}

const LOCKUP_NOT_FOUND = 'BOLTZ_LOCKUP_NOT_FOUND';
const LOCKUP_REJECTED = 'BOLTZ_LOCKUP_REJECTED';

function lockupError(error: unknown): Error | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === LOCKUP_NOT_FOUND) {
    return new LnSwapLockupNotFoundError(errorMessage(error), { cause: error });
  }
  if (code === LOCKUP_REJECTED) {
    return new LnSwapLockupRejectedError(errorMessage(error), { cause: error });
  }
  return undefined;
}

/**
 * A failure here may or may not have reached the network, so the caller must
 * never re-sign; the one safe retry is re-sending the identical bytes.
 *
 * The exception is an absent native module, which throws before any request:
 * treating that as "possibly broadcast" would freeze every swap on a build
 * whose native library failed to load.
 */
async function broadcasting<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    const message = errorMessage(error);
    throw message.includes(NATIVE_MISSING)
      ? new LnSwapSignError(message, { cause: error })
      : new LnSwapBroadcastError(message, { cause: error });
  }
}

const LOG_TAG = 'LnSwapNativeService';

// ============================================
// SERVICE STATE
// ============================================

let isInitialized = false;

// ============================================
// INITIALIZATION
// ============================================

/**
 * Initialize the Boltz UniFFI module
 *
 * @throws Error if native module is not available
 */
export async function initializeUniffi(): Promise<void> {
  if (isInitialized) {
    return;
  }

  const result = await NativeBoltzUniffi.initialize();
  isInitialized = true;

  if (result) {
    logger.log(LOG_TAG, 'UniFFI module initialized successfully');
  } else {
    throw new Error('UniFFI module initialization returned false');
  }
}

/**
 * Ensure UniFFI is initialized
 */
async function ensureInitialized(): Promise<void> {
  if (!isInitialized) {
    await initializeUniffi();
  }
}

// ============================================
// KEYPAIR GENERATION
// ============================================

/**
 * Generate keypair using deterministic derivation from mnemonic
 */
export async function generateKeypairFromMnemonic(
  mnemonic: string,
  passphrase: string | null,
  network: LnSwapNetwork,
  index: number,
  swapType: LnSwapDirection,
): Promise<BoltzUniffiKeyPair> {
  await ensureInitialized();
  return NativeBoltzUniffi.generateKeypair(mnemonic, passphrase, network, index, swapType);
}

/**
 * Generate a preimage for reverse swaps
 */
export async function generateSwapPreimage(): Promise<BoltzUniffiPreimage> {
  await ensureInitialized();
  return NativeBoltzUniffi.generatePreimage();
}

// ============================================
// SWAP CREATION
// ============================================

/**
 * Create a submarine swap (L-BTC -> Lightning)
 */
export async function createSubmarineSwap(
  mnemonic: string,
  passphrase: string | null,
  index: number,
  invoice: string,
  network: LnSwapNetwork,
  electrumUrl: string,
  boltzUrl: string,
  referralId: string | null = null,
): Promise<SubmarineSwapResult> {
  await ensureInitialized();

  const result = await NativeBoltzUniffi.createSubmarineSwap(
    mnemonic,
    passphrase,
    index,
    invoice,
    network,
    electrumUrl,
    boltzUrl,
    referralId,
  );

  logger.log(LOG_TAG, 'Created submarine swap', {
    id: result.id,
    outAmount: result.outAmount,
  });

  return result;
}

/**
 * Create a reverse swap (Lightning -> L-BTC)
 */
export async function createReverseSwap(
  mnemonic: string,
  passphrase: string | null,
  index: number,
  outAmount: number,
  outAddress: string | null,
  network: LnSwapNetwork,
  electrumUrl: string,
  boltzUrl: string,
  description: string | null = null,
  referralId: string | null = null,
): Promise<ReverseSwapResult> {
  await ensureInitialized();

  const result = await NativeBoltzUniffi.createReverseSwap(
    mnemonic,
    passphrase,
    index,
    outAmount,
    outAddress,
    network,
    electrumUrl,
    boltzUrl,
    description,
    referralId,
  );

  logger.log(LOG_TAG, 'Created reverse swap', {
    id: result.id,
    outAmount: result.outAmount,
  });

  return result;
}

// ============================================
// SWAP MANAGEMENT
// ============================================

/**
 * Restore a swap from JSON
 */
export async function restoreSwap(jsonStr: string): Promise<RestoredSwapInfo> {
  await ensureInitialized();
  return NativeBoltzUniffi.restoreSwap(jsonStr);
}

/**
 * Get swap info for an active swap
 */
export async function getSwapInfo(swapId: string): Promise<SwapInfo> {
  await ensureInitialized();
  return NativeBoltzUniffi.getSwapInfo(swapId);
}

/**
 * Serialize swap to JSON for storage
 */
export async function serializeSwap(swapId: string): Promise<string> {
  await ensureInitialized();
  return NativeBoltzUniffi.serializeSwap(swapId);
}

/**
 * Dispose a swap from memory
 */
export async function disposeSwap(swapId: string): Promise<boolean> {
  await ensureInitialized();
  return NativeBoltzUniffi.disposeSwap(swapId);
}

// ============================================
// CLAIM / REFUND
// ============================================

/**
 * Claim a reverse swap (cooperative MuSig2 first, then non-cooperative fallback)
 */
export async function claimReverseSwap(
  swapId: string,
  outAddress: string,
  minerFeeSats: number,
  tryCooperate: boolean = true,
): Promise<string> {
  await ensureInitialized();

  const signedTx = await signing(() =>
    NativeBoltzUniffi.claim(swapId, outAddress, minerFeeSats, tryCooperate),
  );

  logger.log(LOG_TAG, 'Claimed reverse swap', {
    swapId,
    cooperative: tryCooperate,
  });

  return signedTx;
}

/**
 * Refund a submarine swap (cooperative MuSig2 first, then non-cooperative fallback)
 */
export async function refundSubmarineSwap(
  swapId: string,
  outAddress: string,
  minerFeeSats: number,
  tryCooperate: boolean = true,
): Promise<string> {
  await ensureInitialized();

  const signedTx = await signing(() =>
    NativeBoltzUniffi.refund(swapId, outAddress, minerFeeSats, tryCooperate),
  );

  logger.log(LOG_TAG, 'Refunded submarine swap', {
    swapId,
    cooperative: tryCooperate,
  });

  return signedTx;
}

/**
 * Cooperative close for submarine swap after Boltz pays the invoice
 */
export async function coopCloseSubmarine(swapId: string): Promise<boolean> {
  await ensureInitialized();
  return signing(() => NativeBoltzUniffi.coopCloseSubmarine(swapId));
}

/**
 * Get preimage after submarine swap completes
 */
export async function getCompletedSubmarinePreimage(swapId: string): Promise<string> {
  await ensureInitialized();
  return NativeBoltzUniffi.getCompletedSubmarinePreimage(swapId);
}

// ============================================
// BROADCASTING
// ============================================

/**
 * Broadcast transaction via local Electrum
 */
export async function broadcastViaElectrum(swapId: string, signedHex: string): Promise<string> {
  await ensureInitialized();
  return broadcasting(() => NativeBoltzUniffi.broadcastLocal(swapId, signedHex));
}

/**
 * Broadcast transaction via Boltz API
 */
export async function broadcastViaBoltz(swapId: string, signedHex: string): Promise<string> {
  await ensureInitialized();
  return broadcasting(() => NativeBoltzUniffi.broadcastBoltz(swapId, signedHex));
}

// ============================================
// TRANSACTION SIZE ESTIMATES
// ============================================

/**
 * Get claim transaction size estimate
 */
export async function getClaimTxSize(swapId: string, isCooperative: boolean): Promise<number> {
  await ensureInitialized();
  return NativeBoltzUniffi.claimTxSize(swapId, isCooperative);
}

/**
 * Get refund transaction size estimate
 */
export async function getRefundTxSize(swapId: string, isCooperative: boolean): Promise<number> {
  await ensureInitialized();
  return NativeBoltzUniffi.refundTxSize(swapId, isCooperative);
}

// ============================================
// EXPORTS
// ============================================

export const lnSwapNativeService = {
  // Initialization
  initializeUniffi,

  // Keypair generation
  generateKeypairFromMnemonic,
  generateSwapPreimage,

  // Swap creation
  createSubmarineSwap,
  createReverseSwap,

  // Swap management
  restoreSwap,
  getSwapInfo,
  serializeSwap,
  disposeSwap,

  // Claim / Refund
  claimReverseSwap,
  refundSubmarineSwap,
  coopCloseSubmarine,
  getCompletedSubmarinePreimage,

  // Broadcasting
  broadcastViaElectrum,
  broadcastViaBoltz,

  // Transaction size estimates
  getClaimTxSize,
  getRefundTxSize,
};

// Re-export types for convenience
export type {
  LnSwapNetwork,
  LnSwapDirection,
  BoltzUniffiKeyPair,
  BoltzUniffiPreimage,
  SubmarineSwapResult,
  ReverseSwapResult,
  RestoredSwapInfo,
  SwapInfo,
} from './NativeBoltzUniffi';
