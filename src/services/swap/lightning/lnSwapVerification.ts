import * as ecc from '@bitcoinerlab/secp256k1';
import * as bitcoin from 'bitcoinjs-lib';
import { bytesEqual } from '../../address/base58AddressValidator';
import { MSATS_PER_SAT } from '../../address/bolt11';
import type { KeyPairStorageModel, PreImageStorageModel } from './LnSwapKeyStorage';
import { computeLnSwapAmounts, LnSwapKind, type LnSwapFeeInfo } from './LnSwapTypes';
import { LnSwapSecretsMismatchError } from './lnSwapNativeErrors';

const PREIMAGE_BYTES = 32;
const EVEN_LENGTH_HEX = /^(?:[0-9a-f]{2})+$/i;

/** The script fields the saved secrets must match, as read back from the stored JSON. */
interface LnSwapScriptKeys {
  receiver_pubkey?: unknown;
  sender_pubkey?: unknown;
  hashlock?: unknown;
}

export function submarineLockupAmount(invoiceAmount: number, fees: LnSwapFeeInfo): number {
  const { serviceFee, networkFee } = computeLnSwapAmounts(
    invoiceAmount,
    fees,
    LnSwapKind.SUBMARINE,
  );
  return invoiceAmount + serviceFee + networkFee;
}

// Sub-sat invoice amounts round up, so the bound never undercuts the provider.
export function maxSubmarineLockupAmount(
  invoiceAmountMsats: number | undefined,
  fees: LnSwapFeeInfo,
): number | undefined {
  if (invoiceAmountMsats === undefined) {
    return undefined;
  }
  return submarineLockupAmount(Math.ceil(invoiceAmountMsats / MSATS_PER_SAT), fees);
}

export function isSubmarineLockupApproved(
  lockupAmount: number,
  maxLockupAmount: number | undefined,
): boolean {
  return (
    maxLockupAmount !== undefined &&
    Number.isSafeInteger(maxLockupAmount) &&
    Number.isSafeInteger(lockupAmount) &&
    lockupAmount > 0 &&
    lockupAmount <= maxLockupAmount
  );
}

// `Buffer.from` drops whatever does not decode, so a damaged value would be compared in part.
function hexBytes(value: unknown): Buffer | undefined {
  return typeof value === 'string' && EVEN_LENGTH_HEX.test(value)
    ? Buffer.from(value, 'hex')
    : undefined;
}

// Compared as points: the script may carry the key compressed or not.
function isKeyOf(secretKey: unknown, publicKey: unknown): boolean {
  const scalar = hexBytes(secretKey);
  const point = hexBytes(publicKey);
  try {
    if (!scalar || !ecc.isPrivate(scalar) || !point || !ecc.isPoint(point)) return false;
    const derived = ecc.pointFromScalar(scalar, true);
    return !!derived && bytesEqual(derived, ecc.pointCompress(point, true));
  } finally {
    scalar?.fill(0);
  }
}

function isPreimageOf(preimage: unknown, hashlock: unknown): boolean {
  const bytes = hexBytes(preimage);
  try {
    return (
      bytes?.length === PREIMAGE_BYTES &&
      typeof hashlock === 'string' &&
      Buffer.from(bitcoin.crypto.hash160(bytes)).toString('hex') === hashlock.toLowerCase()
    );
  } finally {
    bytes?.fill(0);
  }
}

/**
 * Throws unless the saved secrets can settle the swap: the key must be the script's key for our
 * side, and a reverse swap's preimage must open the hashlock. A refund never reads the preimage.
 *
 * Has to run before the native module sees the swap: a cooperative claim hands the provider the
 * preimage before it signs, so with the right preimage and a foreign key the provider settles
 * the invoice and the lockup can never be claimed.
 */
export function verifyLnSwapSecrets(
  kind: LnSwapKind,
  script: LnSwapScriptKeys | null,
  keypair: KeyPairStorageModel,
  preimage: PreImageStorageModel,
): void {
  const isReverse = kind === LnSwapKind.REVERSE;
  const ourKey = isReverse ? script?.receiver_pubkey : script?.sender_pubkey;
  if (!isKeyOf(keypair.secretKey, ourKey)) {
    throw new LnSwapSecretsMismatchError(
      `Saved key is not the swap's ${isReverse ? 'claim' : 'refund'} key`,
    );
  }
  if (isReverse && !isPreimageOf(preimage.value, script?.hashlock)) {
    throw new LnSwapSecretsMismatchError("Saved preimage does not open the swap's hashlock");
  }
}
