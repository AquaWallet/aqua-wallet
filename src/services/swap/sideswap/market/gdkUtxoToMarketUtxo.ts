/**
 * Map GDK Liquid UTXOs → SideSwap market `Utxo` (incl. nested-segwit redeem_script).
 *
 * SideSwap supports P2WPKH (native), P2SH-P2WPKH (nested), and AMP multisig.
 * Aqua Liquid singlesig is p2sh-p2wpkh — redeem_script must be the witness program
 * `0014{HASH160(pubkey)}`. Native p2wpkh must send redeem_script: null.
 *
 * @see https://sideswap.io/docs/ (UTXO object / redeem_script)
 */

import * as bitcoin from 'bitcoinjs-lib';
import type { GdkUtxo } from '../../../gdk/models/GdkConfig';
import { SwapProviderError, SwapProviderErrorCode } from '../../errors';
import type { MarketUtxo } from './MarketTypes';

/** Address types SideSwap market accepts for singlesig Aqua wallets. */
const SUPPORTED_ADDRESS_TYPES = new Set(['p2wpkh', 'p2sh-p2wpkh']);

/**
 * Build P2SH-P2WPKH redeem script (witness program) from compressed pubkey hex.
 * Format: OP_0 PUSH20 <hash160(pubkey)> → `0014` + 40 hex chars.
 */
export function p2shP2wpkhRedeemScript(publicKeyHex: string): string {
  const pubkey = Buffer.from(publicKeyHex, 'hex');
  if (pubkey.length !== 33) {
    throw new Error(`Expected compressed pubkey (33 bytes), got ${pubkey.length}`);
  }
  const hash = bitcoin.crypto.hash160(pubkey);
  return `0014${Buffer.from(hash).toString('hex')}`;
}

function utxoValidationError(message: string): never {
  throw new SwapProviderError({
    code: SwapProviderErrorCode.VALIDATION_ERROR,
    message,
  });
}

/**
 * Convert a GDK UTXO to SideSwap market UTXO shape.
 * Throws if address_type is unsupported, nested UTXO lacks public_key,
 * or required spend fields are missing.
 */
export function gdkUtxoToMarketUtxo(utxo: GdkUtxo): MarketUtxo {
  const addressType = utxo.address_type || '';

  if (!SUPPORTED_ADDRESS_TYPES.has(addressType)) {
    utxoValidationError(
      `Unsupported Liquid UTXO address_type for SideSwap market: ${addressType || '(missing)'}`,
    );
  }

  let redeem_script: string | null = null;
  if (addressType === 'p2sh-p2wpkh') {
    if (!utxo.public_key) {
      utxoValidationError('p2sh-p2wpkh UTXO missing public_key; cannot build redeem_script');
    }
    redeem_script = p2shP2wpkhRedeemScript(utxo.public_key);
  }

  if (!utxo.txhash) {
    utxoValidationError('GDK UTXO missing required field for SideSwap market: txhash');
  }
  if (!utxo.asset_id) {
    utxoValidationError('GDK UTXO missing required field for SideSwap market: asset_id');
  }
  if (utxo.satoshi == null) {
    utxoValidationError('GDK UTXO missing required field for SideSwap market: satoshi');
  }
  if (!utxo.assetblinder) {
    utxoValidationError('GDK UTXO missing required field for SideSwap market: assetblinder');
  }
  if (!utxo.amountblinder) {
    utxoValidationError('GDK UTXO missing required field for SideSwap market: amountblinder');
  }

  return {
    txid: utxo.txhash,
    vout: utxo.pt_idx ?? 0,
    asset: utxo.asset_id,
    value: utxo.satoshi,
    asset_bf: utxo.assetblinder,
    value_bf: utxo.amountblinder,
    redeem_script,
  };
}
