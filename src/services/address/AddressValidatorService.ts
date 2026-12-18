/**
 * Address Validator Service
 *
 * Provides address validation for Bitcoin, Liquid, Lightning, and alt-USDt networks
 * Uses battle-tested libraries: bitcoinjs-lib, liquidjs-lib, light-bolt11-decoder
 */

import * as bitcoin from 'bitcoinjs-lib';
import * as liquid from 'liquidjs-lib';
import type { DecodedInvoice } from 'light-bolt11-decoder';
import {
  AddressNetworkType,
  AddressValidationResult,
  BitcoinAddressType,
  LiquidAddressType,
  DecodedLightningInvoice,
  ParsedAddress,
  LnurlPayParams,
  LightningSendResolution,
  AddressParseFailureReason,
  type AddressParseResult,
  type ParseInputOptions,
} from './types';
import {
  isEthAddress,
  isTronAddress,
  isBepAddress,
  isSolAddress,
  isPolAddress,
  isTonAddress,
  isAltUsdtAddress,
  isValidLightningAddressFormat,
  isValidLNURL,
} from './patterns';
import { decodeBip21, Bip21Network, createReceiveUri } from './bip21';
import { decodeAltUsdtUri } from './altUsdtUri';
import { decodeBolt11, getAmountSats, getExpiryDate, getSection } from './bolt11';
import { initBitcoinEcc } from './initBitcoinEcc';
import { hasLightningScheme, stripLightningScheme } from './lightningUri';
import { AssetId, Asset } from '../wallet/types';
import { lnurlService } from '../lightning/LnurlService';
// Not the ../swap/lightning barrel: it pulls useLnSwapLimits and, through it, the GDK native module.
import { getLnSwapClient } from '../swap/lightning/LnSwapClient';
import { LnSwapKind } from '../swap/lightning/LnSwapTypes';
import { verifyMrhSignature, LnInvoiceVerificationError } from '../swap/lightning/magicRouting';
import { walletService } from '../wallet/WalletService';
import { moneybadgerClient } from '../moneybadger';
import { looksLikeSamRockLink } from '../samrock/samRockLink';
import { logger } from '../../utils/logger';

/**
 * Magic short_channel_id Boltz embeds in routing hints for reverse swap invoices.
 * Identifies an invoice as Aqua → Aqua (Boltz-to-Boltz) eligible.
 */
const BOLTZ_ROUTING_HINT_CHANNEL_ID = '0846c900051c0000';

const LOG_TAG = 'AddressValidatorService';

/** Alt-USDt chains supported for swaps — gates auto-detection (excludes TON). */
const SUPPORTED_ALT_USDT_IDS: ReadonlySet<AssetId> = new Set(Asset.altUsdtVariants.map(a => a.id));

export interface AddressValidatorDeps {
  /** Spendable L-BTC in sats; funds the submarine swap behind a BIP21 embedded invoice. */
  getSpendableLbtc: () => number;
  fetchReverseSwapBip21: (invoice: string) => Promise<{ bip21: string; signature: string }>;
}

const DEFAULT_DEPS: AddressValidatorDeps = {
  getSpendableLbtc: () => walletService.getBalance(AssetId.LBTC)?.spendable ?? 0,
  fetchReverseSwapBip21: invoice =>
    getLnSwapClient(LnSwapKind.REVERSE).fetchReverseSwapBip21(invoice),
};

export class AddressValidatorService {
  private readonly deps: AddressValidatorDeps;

  constructor(deps: Partial<AddressValidatorDeps> = {}) {
    initBitcoinEcc();
    this.deps = { ...DEFAULT_DEPS, ...deps };
  }

  /**
   * Which on-chain network an address belongs to. Liquid is tried first: an
   * unconfidential Liquid address can also decode as a legacy Bitcoin one.
   */
  detectChain(address: string): 'bitcoin' | 'liquid' | undefined {
    if (this.validateLiquidAddress(address).isValid) return 'liquid';
    if (this.validateBitcoinAddress(address).isValid) return 'bitcoin';
    return undefined;
  }

  /** Supports: P2PKH, P2SH, P2WPKH, P2WSH, P2TR (Taproot) */
  validateBitcoinAddress(
    address: string,
    network: AddressNetworkType = 'mainnet',
  ): AddressValidationResult {
    try {
      const bitcoinNetwork =
        network === 'testnet' ? bitcoin.networks.testnet : bitcoin.networks.bitcoin;

      // Try to decode the address and get output script
      const outputScript = bitcoin.address.toOutputScript(address, bitcoinNetwork);

      // Determine address type
      let addressType: BitcoinAddressType | undefined;

      // Check for Bech32/Bech32m (SegWit/Taproot)
      if (address.startsWith('bc1') || address.startsWith('tb1')) {
        if (address.startsWith('bc1p') || address.startsWith('tb1p')) {
          addressType = BitcoinAddressType.P2TR; // Taproot
        } else if (outputScript.length === 22) {
          addressType = BitcoinAddressType.P2WPKH; // Native SegWit
        } else if (outputScript.length === 34) {
          addressType = BitcoinAddressType.P2WSH; // Native SegWit script
        }
      }
      // Check for legacy/script addresses
      else if (address.startsWith('1') || address.startsWith('m') || address.startsWith('n')) {
        addressType = BitcoinAddressType.P2PKH; // Legacy
      } else if (address.startsWith('3') || address.startsWith('2')) {
        addressType = BitcoinAddressType.P2SH; // Script hash (includes wrapped SegWit)
      }

      return {
        isValid: true,
        network,
        addressType,
      };
    } catch (error) {
      return {
        isValid: false,
        error: error instanceof Error ? error.message : 'Invalid Bitcoin address',
      };
    }
  }

  /** Supports: P2PKH, P2SH, P2WPKH, P2WSH, blinded/confidential addresses */
  validateLiquidAddress(
    address: string,
    network: AddressNetworkType = 'mainnet',
  ): AddressValidationResult {
    try {
      const liquidNetwork =
        network === 'testnet' ? liquid.networks.testnet : liquid.networks.liquid;

      // Try to decode the address
      const outputScript = liquid.address.toOutputScript(address, liquidNetwork);

      // Determine address type
      let addressType: LiquidAddressType = LiquidAddressType.P2PKH;

      // Liquid confidential addresses start with specific prefixes
      // Mainnet blinded: VJ, VT (confidential P2PKH, P2SH)
      // Mainnet blinded: lq1 (confidential SegWit)
      if (
        address.startsWith('VJ') ||
        address.startsWith('VT') ||
        address.startsWith('lq1') ||
        address.startsWith('ert1') // testnet
      ) {
        addressType = LiquidAddressType.BLINDED;
      } else if (address.startsWith('Q') || address.startsWith('XR')) {
        // Unconfidential legacy/script
        addressType = address.startsWith('Q') ? LiquidAddressType.P2PKH : LiquidAddressType.P2SH;
      } else if (address.startsWith('ex1')) {
        // Unconfidential SegWit
        addressType =
          outputScript.length === 22 ? LiquidAddressType.P2WPKH : LiquidAddressType.P2WSH;
      }

      return {
        isValid: true,
        network,
        addressType,
      };
    } catch (error) {
      return {
        isValid: false,
        error: error instanceof Error ? error.message : 'Invalid Liquid address',
      };
    }
  }

  /** Decodes and validates a Lightning invoice (BOLT11). */
  validateLightningInvoice(invoice: string): DecodedLightningInvoice {
    const decoded = decodeBolt11(invoice);
    if (!decoded) {
      return { isValid: false, isExpired: false, error: 'Invalid Lightning invoice' };
    }

    // light-bolt11-decoder returns amount in millisatoshis as a string; convert to sats.
    const amount = getAmountSats(decoded);

    const description = getSection(decoded, 'description')?.value;

    const timestamp = getSection(decoded, 'timestamp')?.value ?? 0;
    const expiryDate = getExpiryDate(decoded);
    const currentTime = Math.floor(Date.now() / 1000);
    const isExpired = currentTime > expiryDate;

    const paymentHash = getSection(decoded, 'payment_hash')?.value;

    return {
      isValid: true,
      isExpired,
      amount: amount > 0 ? amount : undefined,
      description,
      timestamp,
      expiryDate,
      paymentHash,
    };
  }

  isLightning(input: string): boolean {
    // Check BIP21 with lightning invoice
    if (this.isBip21WithInvoice(input)) return true;

    // Check BOLT11 invoice
    if (this.isLightningInvoice(input)) return true;

    // Check Lightning address
    if (isValidLightningAddressFormat(input)) return true;

    // Check LNURL
    if (isValidLNURL(input)) return true;

    return false;
  }

  isBip21WithInvoice(input: string): boolean {
    try {
      const decoded = decodeBip21(input);
      return decoded?.lightning != null;
    } catch {
      return false;
    }
  }

  /**
   * Create BIP21 receive URI for QR code
   * Encodes address with optional amount for Bitcoin/Liquid
   */
  createReceiveUri(address: string, asset: Asset, amount?: number): string {
    return createReceiveUri(address, asset, amount);
  }

  /** Supports Bitcoin and Liquid BIP21 URIs with optional parameters. */
  parseBip21(uri: string): ParsedAddress | null {
    logger.debug(LOG_TAG, 'parseBip21 called');

    const decoded = decodeBip21(uri);
    if (!decoded) {
      logger.debug(LOG_TAG, 'parseBip21: not a valid BIP21 URI');
      return null;
    }

    logger.debug(
      LOG_TAG,
      `parseBip21: decoded - network: ${decoded.network}, amount: ${decoded.amount}, assetId: ${
        decoded.assetId
      }, lightning: ${decoded.lightning ? 'yes' : 'no'}`,
    );

    let assetId: AssetId = decoded.network === Bip21Network.LIQUID ? AssetId.LBTC : AssetId.BTC;

    let declaredAssetId: AssetId | undefined;
    if (decoded.assetId) {
      declaredAssetId = Asset.fromLiquidId(decoded.assetId).id;
      assetId = declaredAssetId;
      logger.debug(LOG_TAG, `parseBip21: mapped Liquid assetId ${decoded.assetId} to ${assetId}`);
    }

    logger.debug(LOG_TAG, `parseBip21: returning result with assetId: ${assetId}`);

    return {
      address: decoded.address,
      amount: decoded.amount, // Already in satoshis from our decodeBip21
      assetId,
      declaredAssetId,
      label: decoded.label,
      message: decoded.message,
      lightningInvoice: decoded.lightning,
    };
  }

  async isValidAddressForAsset(
    address: string,
    assetId: AssetId,
    network: AddressNetworkType = 'mainnet',
    /** When true, accept compatible address formats:
     *  - LayerTwo (L-BTC, Lightning): accept both Lightning AND Liquid addresses
     *  - AnyUsdt: accept any USDT address format */
    accountForCompatibleAssets = true,
  ): Promise<boolean> {
    if (!address || address.trim().length === 0) {
      return false;
    }

    const asset = Asset.fromId(assetId);

    // When accounting for compatible assets, accept any compatible format
    if (accountForCompatibleAssets && asset) {
      if (asset.isLayerTwo()) {
        // L-BTC and Lightning are interchangeable — accept Lightning OR Liquid addresses
        return this.isLightning(address) || this.validateLiquidAddress(address, network).isValid;
      }
      if (asset.isAnyUsdt()) {
        // Any USDT chain is compatible with any other (gated to supported chains).
        return (
          this.detectAltUsdtAsset(address) !== undefined ||
          this.validateLiquidAddress(address, network).isValid
        );
      }
    }

    switch (assetId) {
      case AssetId.BTC:
        return this.validateBitcoinAddress(address, network).isValid;

      case AssetId.LBTC:
      case AssetId.USDT_LIQUID:
        return this.validateLiquidAddress(address, network).isValid;

      case AssetId.LIGHTNING:
        return this.isLightning(address);

      case AssetId.USDT_ETH:
        return isEthAddress(address);

      case AssetId.USDT_TRX:
        return isTronAddress(address);

      case AssetId.USDT_BEP:
        return isBepAddress(address);

      case AssetId.USDT_SOL:
        return isSolAddress(address);

      case AssetId.USDT_POL:
        return isPolAddress(address);

      case AssetId.USDT_TON:
        return isTonAddress(address);

      default:
        return this.validateLiquidAddress(address, network).isValid;
    }
  }

  /** True when `asset` is selected but `address` is not valid for its network */
  private async isWrongNetworkForAsset(address: string, asset?: Asset): Promise<boolean> {
    if (!asset) {
      return false;
    }
    return !(await this.isValidAddressForAsset(address, asset.id));
  }

  // ============================================================================
  // Address Parsing Methods
  // ============================================================================

  /**
   * Address validation failures are expected user-input outcomes, so this returns a
   * discriminated {@link AddressParseResult} (`{ ok: true, parsed }` or
   * `{ ok: false, reason }`) instead of throwing — callers branch on `result.ok`.
   */
  async parseInput(
    input: string,
    asset?: Asset,
    options: ParseInputOptions = {},
  ): Promise<AddressParseResult> {
    // A BTCPay setup link carries a live one-time code; everything below can POST the raw input
    // to the MoneyBadger decoder, so it must stop here.
    if (looksLikeSamRockLink(input)) {
      return { ok: false, reason: AddressParseFailureReason.InvalidAddress };
    }

    // A bare invoice with a bad Boltz signature is a hard failure.
    try {
      return await this.parseInputInner(input, asset, options);
    } catch (error) {
      if (error instanceof LnInvoiceVerificationError) {
        return { ok: false, reason: AddressParseFailureReason.LnInvoiceError };
      }
      throw error;
    }
  }

  private async parseInputInner(
    input: string,
    asset: Asset | undefined,
    options: ParseInputOptions,
  ): Promise<AddressParseResult> {
    logger.debug(LOG_TAG, `parseInput called, asset: ${asset?.id}`);

    if (!input || input.trim().length === 0) {
      logger.debug(LOG_TAG, 'parseInput: empty input');
      return { ok: false, reason: AddressParseFailureReason.Empty };
    }

    const trimmedInput = input.trim();

    // BIP21 first — scheme-prefixed URIs never match the bare-address paths below.
    const bip21Result = this.parseBip21(trimmedInput);
    if (bip21Result) {
      logger.debug(LOG_TAG, 'parseInput: BIP21 parsed successfully');
      return this.resolveBip21(bip21Result, asset);
    }

    const altUsdtUri = decodeAltUsdtUri(trimmedInput);
    if (altUsdtUri.kind === 'invalid') {
      logger.debug(LOG_TAG, 'parseInput: alt-USDt payment URI rejected');
      return { ok: false, reason: AddressParseFailureReason.InvalidAddress };
    }
    if (altUsdtUri.kind === 'ok') {
      return this.resolveBip21(altUsdtUri.parsed, asset);
    }

    // Bare input: detect the implied asset, then apply the switchedAsset rules.
    // For an ambiguous 0x address keep the selected alt-USDt variant when it is among
    // the candidates — prevents spurious BEP→ETH flips before the network picker.
    const detectedAsset = this.parseAsset(trimmedInput);
    const ambiguousAssetIds = this.getAmbiguousAltUsdtAssets(trimmedInput);
    const effectiveDetected = asset && ambiguousAssetIds.includes(asset.id) ? asset : detectedAsset;
    const resolvedAsset = this.switchedAsset(asset, effectiveDetected) ?? asset;
    logger.debug(
      LOG_TAG,
      `parseInput: detectedAsset = ${detectedAsset?.id}, resolvedAsset = ${resolvedAsset?.id}`,
    );

    if (!resolvedAsset) {
      logger.log(LOG_TAG, 'parseInput: no known format matched, trying MoneyBadger decode');
      const moneybadgerParsed = await this.decodeMoneybadger(trimmedInput, options);
      if (moneybadgerParsed) {
        return { ok: true, parsed: moneybadgerParsed };
      }
      return { ok: false, reason: AddressParseFailureReason.InvalidAddress };
    }

    // Lightning-specific parsing - only for LayerTwo assets (Lightning, LBTC),
    // including flows switched to Lightning from a compatible asset (BTC).
    if (resolvedAsset.isLayerTwo()) {
      if (this.isLightningInvoice(trimmedInput)) {
        logger.debug(LOG_TAG, 'parseInput: detected Lightning invoice');
        const result = await this.parseLightningInvoice(trimmedInput);
        if (!result) {
          return { ok: false, reason: AddressParseFailureReason.InvalidAddress };
        }
        logger.debug(LOG_TAG, `parseInput: Lightning invoice parsed, amount: ${result.amount}`);
        return { ok: true, parsed: result };
      }

      // Lightning address (user@domain.com)
      if (isValidLightningAddressFormat(trimmedInput)) {
        logger.debug(LOG_TAG, 'parseInput: detected Lightning address format');
        return { ok: true, parsed: await this.parseLightningAddress(trimmedInput) };
      }

      // LNURL
      if (isValidLNURL(trimmedInput)) {
        logger.debug(LOG_TAG, 'parseInput: detected LNURL');
        return { ok: true, parsed: await this.parseLnurl(trimmedInput) };
      }

      // MoneyBadger QR (last resort for a selected layer-two asset)
      const moneybadgerParsed = await this.decodeMoneybadger(trimmedInput, options);
      if (moneybadgerParsed) {
        logger.debug(LOG_TAG, 'parseInput: detected MoneyBadger QR');
        return { ok: true, parsed: moneybadgerParsed };
      }
    }

    if (await this.isWrongNetworkForAsset(trimmedInput, asset)) {
      logger.debug(LOG_TAG, `parseInput: input is not valid for selected asset ${asset?.id}`);
      // Recognized as a different asset → nonMatchingAssetId; otherwise invalid.
      return {
        ok: false,
        reason: detectedAsset
          ? AddressParseFailureReason.NonMatchingAssetId
          : AddressParseFailureReason.InvalidAddress,
      };
    }

    // Bitcoin address
    const btcResult = this.validateBitcoinAddress(trimmedInput);
    if (btcResult.isValid) {
      logger.debug(LOG_TAG, `parseInput: valid Bitcoin address, type: ${btcResult.addressType}`);
      return { ok: true, parsed: { address: trimmedInput, assetId: resolvedAsset.id } };
    }

    // Liquid address
    const liquidResult = this.validateLiquidAddress(trimmedInput);
    if (liquidResult.isValid) {
      logger.debug(LOG_TAG, `parseInput: valid Liquid address, type: ${liquidResult.addressType}`);
      return { ok: true, parsed: { address: trimmedInput, assetId: resolvedAsset.id } };
    }

    // Alt-USDT addresses
    if (isAltUsdtAddress(trimmedInput)) {
      const altAssetId = this.detectAltUsdtAsset(trimmedInput);
      if (altAssetId) {
        logger.debug(LOG_TAG, `parseInput: valid alt-USDT address, assetId: ${resolvedAsset.id}`);
        return {
          ok: true,
          parsed: {
            address: trimmedInput,
            assetId: resolvedAsset.id,
            ...(ambiguousAssetIds.length > 1 ? { ambiguousAssetIds } : {}),
          },
        };
      }
    }

    logger.debug(LOG_TAG, 'parseInput: no valid address format detected');
    return { ok: false, reason: AddressParseFailureReason.InvalidAddress };
  }

  /**
   * Resolve a decoded payment URI (BIP21 or alt-USDt) into a parse result.
   *
   * Prefers an embedded lightning invoice when the flow can pay it (see
   * shouldPreferEmbeddedInvoice). An unusable invoice — undecodable, bad Boltz
   * signature, or expired on a flow with a payable on-chain fallback — falls back to
   * the URI's on-chain address.
   */
  private async resolveBip21(
    bip21Result: ParsedAddress,
    asset?: Asset,
  ): Promise<AddressParseResult> {
    if (bip21Result.lightningInvoice && this.shouldPreferEmbeddedInvoice(asset)) {
      logger.debug(LOG_TAG, 'parseInput: BIP21 contains lightning invoice, parsing...');
      // Embedded-LN failure (bad signature, expired) falls back to the on-chain BIP21 address.
      let lightningResult: ParsedAddress | null = null;
      try {
        lightningResult = await this.parseLightningInvoice(bip21Result.lightningInvoice);
      } catch (error) {
        logger.debug(LOG_TAG, 'parseInput: embedded lightning parse failed, using on-chain', error);
      }
      if (lightningResult) {
        if (lightningResult.isAquaToAquaSwap) {
          // Boltz routing hint detected: the invoice resolves to a Liquid address.
          // Return as a Liquid transaction — do NOT re-attach the lightning invoice.
          logger.debug(LOG_TAG, 'parseInput: Boltz-to-Boltz routing hint — returning as Liquid');
          return { ok: true, parsed: lightningResult };
        }
        // An expired invoice falls back to on-chain only where that fallback is payable
        // (BTC flows); L2 flows surface the expired invoice so the user sees why.
        if (!lightningResult.isExpired || asset?.isLayerTwo()) {
          logger.debug(LOG_TAG, 'parseInput: returning BIP21 with lightning invoice');
          return {
            ok: true,
            parsed: { ...lightningResult, lightningInvoice: bip21Result.lightningInvoice },
          };
        }
        logger.debug(LOG_TAG, 'parseInput: embedded invoice expired, using on-chain');
      }
    }

    if (bip21Result.declaredAssetId === AssetId.UNKNOWN) {
      logger.debug(LOG_TAG, 'parseInput: BIP21 assetid is not in the supported asset list');
      return { ok: false, reason: AddressParseFailureReason.AssetNotInManagedAssets };
    }

    if (
      asset &&
      bip21Result.declaredAssetId &&
      bip21Result.declaredAssetId !== asset.id &&
      !asset.isCompatibleWith(Asset.fromId(bip21Result.declaredAssetId))
    ) {
      logger.debug(
        LOG_TAG,
        `parseInput: BIP21 assetid ${bip21Result.declaredAssetId} does not match selected asset ${asset.id}`,
      );
      return { ok: false, reason: AddressParseFailureReason.NonMatchingAssetId };
    }

    if (await this.isWrongNetworkForAsset(bip21Result.address, asset)) {
      logger.debug(
        LOG_TAG,
        `parseInput: payment URI address not valid for selected asset ${asset?.id}`,
      );
      return { ok: false, reason: AddressParseFailureReason.NonMatchingAssetId };
    }

    // Apply the switch rules so the returned assetId is the final send asset (e.g.
    // `liquidnetwork:` on an L-USDt flow resolves to L-USDt, not the scheme default
    // L-BTC). parseBip21 always sets assetId; the UNKNOWN fallback is for the type.
    const uriAsset = Asset.fromId(bip21Result.assetId ?? AssetId.UNKNOWN);
    const resolvedAssetId = (this.switchedAsset(asset, uriAsset) ?? asset ?? uriAsset).id;
    logger.debug(LOG_TAG, `parseInput: returning payment URI result, assetId: ${resolvedAssetId}`);
    return { ok: true, parsed: { ...bip21Result, assetId: resolvedAssetId } };
  }

  /**
   * The asset the flow should switch to when the input implies a compatible-but-different
   * asset, or undefined when no switch applies (the caller keeps the selected asset;
   * incompatible inputs are rejected by the network checks). With no selected asset the
   * detected asset is adopted as-is.
   */
  private switchedAsset(
    selected: Asset | undefined,
    detected: Asset | undefined,
  ): Asset | undefined {
    if (!selected) return detected;
    if (!detected) return undefined;
    // RN registers alt-USDt variants with network 'liquid', so "on-chain Liquid"
    // must exclude them.
    if (selected.isAltUsdt() && detected.isLiquidNetwork() && !detected.isAltUsdt()) {
      return Asset.fromId(AssetId.USDT_LIQUID);
    }
    if (selected.isCompatibleWith(detected)) return detected;
    return undefined;
  }

  /**
   * Whether a BIP21 embedded lightning invoice should be attempted for this flow.
   * L2 flows always try it (the on-chain fallback of a `bitcoin:` URI is unusable
   * there anyway); BTC and auto-detect flows only when there is L-BTC to fund the
   * submarine swap; assets incompatible with Lightning never.
   */
  private shouldPreferEmbeddedInvoice(asset?: Asset): boolean {
    if (asset?.isLayerTwo()) return true;
    if (asset && !asset.isCompatibleWith(Asset.fromId(AssetId.LIGHTNING))) return false;
    return this.deps.getSpendableLbtc() > 0;
  }

  parseAsset(input: string): Asset | undefined {
    const lowerInput = input.toLowerCase();

    // Lightning invoice
    if (
      hasLightningScheme(input) ||
      lowerInput.startsWith('lnbc') ||
      lowerInput.startsWith('lntb')
    ) {
      return Asset.fromId(AssetId.LIGHTNING);
    }

    // Lightning address
    if (isValidLightningAddressFormat(input)) {
      return Asset.fromId(AssetId.LIGHTNING);
    }

    // LNURL
    if (isValidLNURL(input)) {
      return Asset.fromId(AssetId.LIGHTNING);
    }

    // BIP21
    if (lowerInput.startsWith('bitcoin:')) {
      return Asset.fromId(AssetId.BTC);
    }
    if (lowerInput.startsWith('liquidnetwork:')) {
      return Asset.fromId(AssetId.LBTC);
    }

    // Bitcoin address
    if (this.validateBitcoinAddress(input).isValid) {
      return Asset.fromId(AssetId.BTC);
    }

    // Liquid address
    if (this.validateLiquidAddress(input).isValid) {
      return Asset.fromId(AssetId.LBTC);
    }

    // Alt-USDT
    const altAssetId = this.detectAltUsdtAsset(input);
    if (altAssetId) {
      return Asset.fromId(altAssetId);
    }

    return undefined;
  }

  /** Actually tries to decode the invoice, not just a prefix check. */
  isLightningInvoice(input: string): boolean {
    return decodeBolt11(input) !== undefined;
  }

  /** Checks for Boltz routing hints first (Aqua → Aqua direct Liquid swap). */
  async parseLightningInvoice(input: string): Promise<ParsedAddress | null> {
    const invoice = stripLightningScheme(input).toLowerCase();

    const decoded = decodeBolt11(invoice);
    if (!decoded) return null;

    // Check for Boltz routing hint (Aqua → Aqua direct Liquid swap)
    const boltzResult = await this.parseBoltzRoutingHint(invoice, decoded);
    if (boltzResult) return boltzResult;

    const amount = getAmountSats(decoded);
    const isExpired = Math.floor(Date.now() / 1000) > getExpiryDate(decoded);

    return {
      address: invoice,
      amount: amount > 0 ? amount : undefined,
      assetId: AssetId.LIGHTNING,
      isExpired,
    };
  }

  /**
   * Detect and resolve a Boltz reverse swap routing hint embedded in a BOLT11 invoice.
   *
   * Boltz embeds a routing hint with a magic short_channel_id when an invoice was
   * generated by an Aqua Reverse Swap. If detected, fetch the signed Liquid BIP21
   * from Boltz and verify its Schnorr signature.
   */
  private async parseBoltzRoutingHint(
    invoice: string,
    decoded: DecodedInvoice,
  ): Promise<ParsedAddress | null> {
    try {
      // light-bolt11-decoder exposes route_hints as an array of routes, each route
      // being an array of hops. Boltz embeds its magic short_channel_id in the
      // first hop of the first route.
      const firstHop = decoded.route_hints?.[0]?.[0];
      if (!firstHop) return null;

      // Only process invoices with Boltz's magic channel ID
      if (firstHop.short_channel_id !== BOLTZ_ROUTING_HINT_CHANNEL_ID) return null;

      const pubkey = firstHop.pubkey;
      if (!pubkey) return null;

      // Fetch signed BIP21 from Boltz for this invoice
      const { bip21, signature } = await this.deps.fetchReverseSwapBip21(invoice);

      const parsedBip21 = this.parseBip21(bip21);
      if (!parsedBip21?.address) return null;

      // The signature covers only the address — the rest of the BIP21 is
      // unauthenticated, so require an L-BTC URI with an amount before trusting it.
      if (parsedBip21.assetId !== AssetId.LBTC || !parsedBip21.amount) return null;

      // Verify Boltz's signature so a tampered /bip21 can't redirect the payment.
      if (!verifyMrhSignature(parsedBip21.address, pubkey, signature)) {
        throw new LnInvoiceVerificationError();
      }

      const invoiceSats = getAmountSats(decoded);
      // Amountless invoices can't be Boltz reverse swaps — treat as a plain LN invoice.
      if (invoiceSats <= 0) return null;
      logger.debug(
        LOG_TAG,
        `[Boltz] routing hint - invoice: ${invoiceSats} sats - bip21: ${parsedBip21.amount} sats`,
      );

      // Amount comes from the invoice (pre-fee), never from the unauthenticated BIP21
      return {
        ...parsedBip21,
        assetId: AssetId.LBTC,
        isAquaToAquaSwap: true,
        amount: invoiceSats,
      };
    } catch (error) {
      if (error instanceof LnInvoiceVerificationError) {
        throw error; // hard failure — surface it
      }
      // Non-Boltz invoice or network error — not an error condition
      logger.debug(LOG_TAG, '[Boltz] routing hint parse failed', error);
      return null;
    }
  }

  /**
   * Resolve an LNURL / Lightning-Address pay request to a BOLT11 invoice for `amount`,
   * then detect whether the invoice is a Boltz-to-Boltz (Aqua → Aqua) reverse swap.
   *
   * BoB → returns the resolved Liquid address + amount for a direct Liquid send.
   * Non-BoB → returns { isAquaToAquaSwap: false }; the detection invoice is discarded
   *   (caller re-fetches on review so the user's LUD-12 comment is included).
   * Throws on LNURL/HTTP failure — caller surfaces the lightning error message.
   */
  async resolveLightningSend(
    payParams: LnurlPayParams,
    amount: number,
  ): Promise<LightningSendResolution> {
    const result = await lnurlService.callLnurlPay({ payParams, amountSatoshis: amount });

    const parsed = await this.parseLightningInvoice(result.pr);
    if (parsed?.isAquaToAquaSwap) {
      return {
        isAquaToAquaSwap: true,
        address: parsed.address,
        amount: parsed.amount,
      };
    }
    return { isAquaToAquaSwap: false };
  }

  /** Resolves a Lightning address (user@domain.com) to LNURL-pay params via the well-known endpoint. */
  async parseLightningAddress(input: string): Promise<ParsedAddress> {
    return this.resolveLnurlToParsedAddress(input);
  }

  /** Resolves an LNURL (bech32-encoded or LUD-17 scheme) to LNURL-pay params. */
  async parseLnurl(input: string): Promise<ParsedAddress> {
    return this.resolveLnurlToParsedAddress(input);
  }

  /**
   * Shared LNURL resolution logic for both lightning addresses and LNURL strings.
   * Populates exactly one of lnurlPayParams / lnurlWithdrawParams / lnurlError;
   * deciding what a withdraw voucher means is left to the caller, since the send flow
   * rejects it while the scanner routes it to the redeem screen.
   */
  private async resolveLnurlToParsedAddress(input: string): Promise<ParsedAddress> {
    const result = await lnurlService.resolveAddress(input);

    switch (result.kind) {
      case 'pay':
        return {
          address: input,
          assetId: AssetId.LIGHTNING,
          lnurlPayParams: result.payParams,
          amount: result.payParams.isFixedAmount ? result.payParams.minSendableSats : undefined,
        };

      case 'withdraw':
        return {
          address: input,
          assetId: AssetId.LIGHTNING,
          lnurlWithdrawParams: result.withdrawParams,
        };

      case 'error':
        logger.warn(LOG_TAG, `LNURL resolution failed: ${result.error.message}`);
        return { address: input, assetId: AssetId.LIGHTNING, lnurlError: result.error };
    }
  }

  /**
   * Last-resort fallback: decode a MoneyBadger QR string via the Jan3 backend into a
   * Lightning address. Returns null for any failure (unrecognized QR, network error) —
   * the caller treats a null result identically to "not a match" and continues down the
   * normal invalid-address path. Resolves directly to a single ParsedAddress rather than
   * a separate detect-then-resolve step.
   */
  private async decodeMoneybadger(
    input: string,
    { skipMoneybadger = false }: ParseInputOptions,
  ): Promise<ParsedAddress | null> {
    if (skipMoneybadger) return null;
    try {
      const response = await moneybadgerClient.decodeMoneybadger(input);
      if (!response.lightningAddress) return null;
      return await this.resolveLnurlToParsedAddress(response.lightningAddress);
    } catch (error) {
      logger.debug(LOG_TAG, 'MoneyBadger decode failed, treating as not a match', error);
      return null;
    }
  }

  /**
   * Get all possible alt-USDt assets for an address.
   * Used for 0x address disambiguation in the send flow (ETH, BSC, and Polygon share the same format).
   *
   * - 0x addresses → [USDT_ETH, USDT_BEP, USDT_POL] (ambiguous)
   * - Tron T... → [USDT_TRX] (unambiguous)
   * - Solana → [USDT_SOL] (unambiguous)
   * - Otherwise → [] (not alt-USDt)
   */
  getAmbiguousAltUsdtAssets(address: string): AssetId[] {
    let assetIds: AssetId[] = [];
    if (isTronAddress(address)) assetIds = [AssetId.USDT_TRX];
    else if (isSolAddress(address)) assetIds = [AssetId.USDT_SOL];
    else if (isTonAddress(address)) assetIds = [AssetId.USDT_TON];
    // ETH, BSC, and Polygon all use 0x format — ambiguous
    else if (isEthAddress(address)) {
      assetIds = [AssetId.USDT_ETH, AssetId.USDT_BEP, AssetId.USDT_POL];
    }
    // Only surface chains actually supported for swaps (TON excluded).
    return assetIds.filter(id => SUPPORTED_ALT_USDT_IDS.has(id));
  }

  detectAltUsdtAsset(input: string): AssetId | undefined {
    let assetId: AssetId | undefined;
    if (isTronAddress(input)) {
      assetId = AssetId.USDT_TRX;
    } else if (isSolAddress(input)) {
      assetId = AssetId.USDT_SOL;
    } else if (isTonAddress(input)) {
      assetId = AssetId.USDT_TON;
    } else if (isEthAddress(input)) {
      // ETH, BSC, Polygon all use 0x format - default to ETH
      assetId = AssetId.USDT_ETH;
    }
    // Only surface chains actually supported for swaps (TON excluded).
    return assetId && SUPPORTED_ALT_USDT_IDS.has(assetId) ? assetId : undefined;
  }
}

// Export singleton instance
export const addressValidatorService = new AddressValidatorService();
