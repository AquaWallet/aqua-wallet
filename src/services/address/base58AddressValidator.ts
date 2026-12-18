import { base58 } from '@scure/base';
import * as bitcoin from 'bitcoinjs-lib';

const TRON_DECODED_LENGTH = 25; // version(1) + payload(20) + checksum(4)
const TRON_MAINNET_VERSION = 0x41;
const TRON_CHECKSUMMED_PREFIX_LENGTH = 21; // version(1) + payload(20) — the bytes the checksum covers
const CHECKSUM_LENGTH = 4;
const SOLANA_PUBKEY_LENGTH = 32;

/**
 * Byte-wise equality for two Uint8Arrays.
 *
 * Deliberately avoids `Buffer.prototype.equals`: the React Native `buffer` polyfill
 * throws `TypeError: Argument must be a Buffer` when its argument is a plain
 * `Uint8Array`, and bitcoinjs-lib v7's `crypto.sha256` returns exactly that — it
 * re-exports `@noble/hashes` and no longer wraps the digest in a Buffer. Node's native
 * Buffer tolerates a Uint8Array argument, so the crash only surfaced on-device.
 */
export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

/** Tron (TRC-20): Base58Check → 25 bytes, version 0x41, valid double-SHA256 checksum. */
export function isValidTronAddressWithChecksum(address: string): boolean {
  let decoded: Uint8Array;
  try {
    decoded = base58.decode(address);
  } catch {
    return false;
  }
  if (decoded.length !== TRON_DECODED_LENGTH || decoded[0] !== TRON_MAINNET_VERSION) {
    return false;
  }
  const checksummedPrefix = decoded.subarray(0, TRON_CHECKSUMMED_PREFIX_LENGTH);
  const checksum = decoded.subarray(TRON_CHECKSUMMED_PREFIX_LENGTH, TRON_DECODED_LENGTH);
  const expected = bitcoin.crypto
    .sha256(bitcoin.crypto.sha256(checksummedPrefix))
    .subarray(0, CHECKSUM_LENGTH);
  return bytesEqual(checksum, expected);
}

/** Solana (SPL): raw Base58 that decodes to exactly 32 bytes. */
export function isValidSolanaAddressWithDecode(address: string): boolean {
  try {
    return base58.decode(address).length === SOLANA_PUBKEY_LENGTH;
  } catch {
    return false;
  }
}
