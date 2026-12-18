/**
 * Boltz "magic routing hint" signature verification — mirrors boltz-rust v0.4.1
 * verify_mrh_signature: BIP340 schnorr over SHA256(address) against the routing-hint pubkey.
 */

import * as ecc from '@bitcoinerlab/secp256k1';
import * as bitcoin from 'bitcoinjs-lib';
import type { LocalizableError, ErrorLocalizationContext } from '../../errors/LocalizableError';

const SCHNORR_SIG_LENGTH = 64;
const X_ONLY_PUBKEY_LENGTH = 32;
const COMPRESSED_PUBKEY_LENGTH = 33;

/**
 * True only if `signatureHex` (hex 64-byte schnorr) signs `address` under `pubkeyHex`
 * (hex compressed pubkey from the routing hint). Never throws.
 */
export function verifyMrhSignature(
  address: string,
  pubkeyHex: string,
  signatureHex: string,
): boolean {
  try {
    const message = bitcoin.crypto.sha256(Buffer.from(address, 'utf8'));
    const signature = Buffer.from(signatureHex, 'hex');
    const pubkey = Buffer.from(pubkeyHex, 'hex');
    const xOnlyPubkey = pubkey.length === COMPRESSED_PUBKEY_LENGTH ? pubkey.subarray(1) : pubkey;
    if (signature.length !== SCHNORR_SIG_LENGTH || xOnlyPubkey.length !== X_ONLY_PUBKEY_LENGTH) {
      return false;
    }
    return ecc.verifySchnorr(message, xOnlyPubkey, signature);
  } catch {
    return false;
  }
}

/** Thrown when a Boltz MRH signature fails to verify (possible tampered /bip21). */
export class LnInvoiceVerificationError extends Error implements LocalizableError {
  constructor() {
    super('Boltz invoice signature verification failed');
    this.name = 'LnInvoiceVerificationError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('sendAddressBoltzInvoiceError');
  }
}
