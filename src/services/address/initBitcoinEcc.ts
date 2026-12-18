import * as ecc from '@bitcoinerlab/secp256k1';
import { initEccLib } from 'bitcoinjs-lib';

let initialized = false;

/** Register ECC with bitcoinjs-lib so Taproot (bc1p) addresses decode. Call once at startup; idempotent. */
export function initBitcoinEcc(): void {
  if (initialized) {
    return;
  }
  initEccLib(ecc);
  initialized = true;
}
