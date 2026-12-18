import type { LnurlException } from '../lightning/lnurlErrors';
import { AssetId } from '../wallet/types';

export type AddressNetworkType = 'mainnet' | 'testnet';

export interface AddressValidationResult {
  isValid: boolean;
  network?: AddressNetworkType;
  addressType?: string;
  error?: string;
}

export enum BitcoinAddressType {
  P2PKH = 'p2pkh',
  P2SH = 'p2sh',
  P2WPKH = 'p2wpkh',
  P2WSH = 'p2wsh',
  P2TR = 'p2tr',
}

export enum LiquidAddressType {
  P2PKH = 'p2pkh',
  P2SH = 'p2sh',
  P2WPKH = 'p2wpkh',
  P2WSH = 'p2wsh',
  BLINDED = 'blinded',
}

export enum LightningAddressType {
  BOLT11 = 'bolt11',
  LIGHTNING_ADDRESS = 'lightning-address',
  LNURL = 'lnurl',
}

export interface DecodedLightningInvoice {
  isValid: boolean;
  isExpired: boolean;
  amount?: number; // in satoshis
  description?: string;
  timestamp?: number;
  expiryDate?: number;
  paymentHash?: string;
  error?: string;
}

export interface LnurlPayParams {
  tag: string;
  callback: string;
  /** Minimum sendable amount in millisatoshis */
  minSendable: number;
  /** Maximum sendable amount in millisatoshis */
  maxSendable: number;
  metadata: string | null;
  /** Minimum sendable amount in satoshis */
  minSendableSats: number;
  /** Maximum sendable amount in satoshis */
  maxSendableSats: number;
  /** Whether min === max (fixed-amount LNURL) */
  isFixedAmount: boolean;
  /** LUD-12: max comment length the wallet may attach. 0 = not accepted. */
  commentAllowed: number;
}

/** LUD-03 withdrawRequest: a voucher the wallet redeems by handing back an invoice. */
export interface LnurlWithdrawParams {
  tag: string;
  callback: string;
  /** Opaque single-use token echoed back on the callback. Consumed by a successful redeem. */
  k1: string;
  /** Minimum withdrawable amount in millisatoshis */
  minWithdrawable: number;
  /** Maximum withdrawable amount in millisatoshis */
  maxWithdrawable: number;
  defaultDescription: string | null;
  /** Minimum withdrawable amount in satoshis */
  minWithdrawableSats: number;
  /** Maximum withdrawable amount in satoshis */
  maxWithdrawableSats: number;
  /** Whether min === max (voucher for a single fixed amount) */
  isFixedAmount: boolean;
}

/**
 * Parsed address information
 */
export interface ParsedAddress {
  address: string;
  amount?: number;
  /**
   * Final resolved send asset — always set on a successful parse. May differ from the
   * asset passed to parseInput when the input implied a compatible asset:
   * BOLT11 / lightning address / LNURL on a BTC or L-BTC flow →
   * LIGHTNING; Liquid address on an alt-USDt flow → USDT_LIQUID; preferred BIP21
   * embedded invoice → LIGHTNING. Callers MUST adopt this asset for the rest of the
   * flow, and when it is LIGHTNING must check `isExpired` and handle a missing `amount`.
   */
  assetId?: AssetId;
  /** Asset a BIP21 URI explicitly declared via `?assetid=`. */
  declaredAssetId?: AssetId;
  /**
   * All candidate alt-USDt assets for an ambiguous 0x address ([ETH, BEP, POL]);
   * `assetId` holds the selected asset when it is among the candidates, else the
   * default (ETH). Only set when there is more than one candidate.
   */
  ambiguousAssetIds?: AssetId[];
  message?: string;
  label?: string;
  lightningInvoice?: string;
  extPrivateKey?: string;
  isAquaToAquaSwap?: boolean;
  isExpired?: boolean;
  lnurlPayParams?: LnurlPayParams;
  /** Set instead of lnurlPayParams when the LNURL is a LUD-03 withdraw voucher. */
  lnurlWithdrawParams?: LnurlWithdrawParams;
  /**
   * Why LNURL resolution failed. For `ServiceRejected` its message is the remote service's
   * untrusted text: only ever render it through an interpolated slot, never as a format string.
   */
  lnurlError?: LnurlException;
}

/**
 * Result of resolving an LNURL / Lightning-Address pay request to a BOLT11 invoice
 * and detecting whether it is a Boltz-to-Boltz (Aqua → Aqua) reverse swap.
 */
export interface LightningSendResolution {
  isAquaToAquaSwap: boolean;
  /** Liquid address from the Boltz-signed BIP21 — present only when isAquaToAquaSwap. */
  address?: string;
  /** Invoice amount in sats (pre-fee) — present only when isAquaToAquaSwap. */
  amount?: number;
}

export enum AddressParseFailureReason {
  Empty = 'empty',
  NonMatchingAssetId = 'nonMatchingAssetId',
  AssetNotInManagedAssets = 'assetNotInManagedAssets',
  InvalidAddress = 'invalidAddress',
  /** Boltz magic-routing-hint signature failed to verify (possible tampered /bip21). */
  LnInvoiceError = 'boltzInvoiceError',
}

export interface ParseInputOptions {
  /** For input the user did not submit (clipboard auto-paste): the MoneyBadger decode POSTs the
   *  raw text to the backend, so it must not run. */
  skipMoneybadger?: boolean;
}

export type AddressParseResult =
  | { ok: true; parsed: ParsedAddress }
  | { ok: false; reason: AddressParseFailureReason };
