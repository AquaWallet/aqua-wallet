/**
 * TypeScript interface to the native AquaBoltzUniffi module (boltz-rust UniFFI bindings) for
 * Boltz Lightning submarine swaps.
 *
 * - Submarine swaps move L-BTC -> Lightning, Reverse swaps move Lightning -> L-BTC.
 * - Falls back to a mock implementation whose methods reject (except `initialize`, which
 *   resolves `false`) when the native module isn't linked on this platform/build.
 * - Covers the full swap lifecycle: create, claim, refund, restore, and serialize; claim/refund
 *   support both cooperative (MuSig2) and non-cooperative signing; keys derive deterministically
 *   from the wallet mnemonic.
 */
import { NativeModules } from 'react-native';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'NativeBoltzUniffi';

// ============================================
// TYPES
// ============================================

export type LnSwapNetwork = 'Liquid' | 'LiquidTestnet';

export type LnSwapDirection = 'Submarine' | 'Reverse';

export interface BoltzUniffiKeyPair {
  secretKey: string;
  publicKey: string;
}

export interface BoltzUniffiPreimage {
  value: string;
  sha256: string;
  hash160: string;
}

export interface SubmarineSwapResult {
  id: string;
  invoice: string;
  outAmount: number;
  scriptAddress: string;
  blindingKey: string;
  json: string;
}

export interface ReverseSwapResult {
  id: string;
  invoice: string;
  outAmount: number;
  scriptAddress: string;
  blindingKey: string;
  json: string;
  preimage: BoltzUniffiPreimage;
}

export interface RestoredSwapInfo {
  id: string;
  kind: LnSwapDirection;
  invoice: string;
  outAmount: number;
  scriptAddress: string;
}

export interface SwapInfo {
  id: string;
  kind: LnSwapDirection;
  network: LnSwapNetwork;
  invoice: string;
  outAmount: number;
  scriptAddress: string;
  blindingKey: string;
}

// ============================================
// NATIVE MODULE INTERFACE
// ============================================

export interface INativeBoltzUniffi {
  initialize(): Promise<boolean>;

  generateKeypair(
    mnemonic: string,
    passphrase: string | null,
    network: LnSwapNetwork,
    index: number,
    swapType: LnSwapDirection,
  ): Promise<BoltzUniffiKeyPair>;

  generatePreimage(): Promise<BoltzUniffiPreimage>;

  /**
   * Create a submarine swap (L-BTC -> Lightning)
   *
   * @param index - Key derivation index
   */
  createSubmarineSwap(
    mnemonic: string,
    passphrase: string | null,
    index: number,
    invoice: string,
    network: LnSwapNetwork,
    electrumUrl: string,
    boltzUrl: string,
    referralId: string | null,
  ): Promise<SubmarineSwapResult>;

  /**
   * Create a reverse swap (Lightning -> L-BTC)
   *
   * @param index - Key derivation index
   * @param outAmount - Amount to receive, in satoshis
   * @param outAddress - Liquid address (null to specify later)
   * @returns Swap details; `invoice` is the Lightning invoice the caller must pay
   */
  createReverseSwap(
    mnemonic: string,
    passphrase: string | null,
    index: number,
    outAmount: number,
    outAddress: string | null,
    network: LnSwapNetwork,
    electrumUrl: string,
    boltzUrl: string,
    description: string | null,
    referralId: string | null,
  ): Promise<ReverseSwapResult>;

  restoreSwap(jsonStr: string): Promise<RestoredSwapInfo>;

  getSwapInfo(swapId: string): Promise<SwapInfo>;

  serializeSwap(swapId: string): Promise<string>;

  /**
   * Claim a reverse swap (receive L-BTC after paying Lightning)
   *
   * @param outAddress - Liquid address
   * @param minerFeeSats - Miner fee in satoshis
   * @param tryCooperate - Whether to try cooperative (MuSig2) claim first
   * @returns Signed transaction hex
   */
  claim(
    swapId: string,
    outAddress: string,
    minerFeeSats: number,
    tryCooperate: boolean,
  ): Promise<string>;

  /**
   * Refund a submarine swap (recover L-BTC if Lightning payment fails)
   *
   * @param outAddress - Liquid address
   * @param minerFeeSats - Miner fee in satoshis
   * @param tryCooperate - Whether to try cooperative (MuSig2) refund first
   * @returns Signed transaction hex
   */
  refund(
    swapId: string,
    outAddress: string,
    minerFeeSats: number,
    tryCooperate: boolean,
  ): Promise<string>;

  /**
   * Cooperative close for submarine swap
   * Call this after Boltz successfully pays the Lightning invoice
   */
  coopCloseSubmarine(swapId: string): Promise<boolean>;

  getCompletedSubmarinePreimage(swapId: string): Promise<string>;

  broadcastLocal(swapId: string, signedHex: string): Promise<string>;

  broadcastBoltz(swapId: string, signedHex: string): Promise<string>;

  disposeSwap(swapId: string): Promise<boolean>;

  /**
   * Get claim transaction size estimate
   *
   * @returns Size in vbytes
   */
  claimTxSize(swapId: string, isCooperative: boolean): Promise<number>;

  /**
   * Get refund transaction size estimate
   *
   * @returns Size in vbytes
   */
  refundTxSize(swapId: string, isCooperative: boolean): Promise<number>;
}

// ============================================
// MODULE ACCESS
// ============================================

const { AquaBoltzUniffi } = NativeModules;

export const isBoltzUniffiAvailable = (): boolean => {
  return AquaBoltzUniffi != null;
};

const createMockBoltzUniffi = (): INativeBoltzUniffi => ({
  initialize: async () => {
    logger.warn(LOG_TAG, 'Native module not available, using mock');
    return false;
  },
  generateKeypair: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
  generatePreimage: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
  createSubmarineSwap: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
  createReverseSwap: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
  restoreSwap: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
  getSwapInfo: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
  serializeSwap: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
  claim: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
  refund: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
  coopCloseSubmarine: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
  getCompletedSubmarinePreimage: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
  broadcastLocal: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
  broadcastBoltz: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
  disposeSwap: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
  claimTxSize: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
  refundTxSize: async () => {
    throw new Error('NativeBoltzUniffi: Native module not available');
  },
});

export { isBoltzUniffiAvailable as isUniffiAvailable };

const NativeBoltzUniffi: INativeBoltzUniffi = isBoltzUniffiAvailable()
  ? (AquaBoltzUniffi as INativeBoltzUniffi)
  : createMockBoltzUniffi();

export default NativeBoltzUniffi;
