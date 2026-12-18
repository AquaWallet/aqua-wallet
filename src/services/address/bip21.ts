/**
 * BIP21 URI encode/decode for Bitcoin and Liquid receive addresses.
 *
 * - Amounts cross the module boundary in satoshis but are written to the URI as decimal
 *   BTC strings.
 * - `liquidtestnet:` decodes to the same `Bip21Network.LIQUID` as `liquidnetwork:` — there
 *   is no separate testnet network value.
 */
import { Asset, AssetId } from '../wallet/types';
import { logger } from '../../utils/logger';
import { utilsService } from '../utils/UtilsService';
import { DisplayUnit } from '../utils/units';

const LOG_TAG = 'BIP21';

export enum Bip21Network {
  BITCOIN = 'bitcoin',
  LIQUID = 'liquid',
}

const BITCOIN_SCHEME = 'bitcoin:';
const LIQUID_SCHEME = 'liquidnetwork:';
const LIQUID_TESTNET_SCHEME = 'liquidtestnet:';

/**
 * Every scheme an address can arrive behind, for stripping only. Wider than the three
 * `decodeBip21` accepts: physical chips are printed with an uppercase `BITCOIN:` or the
 * short `liquid:`, and some encoders add `//`.
 */
const ADDRESS_URI_SCHEME = /^(bitcoin|liquidnetwork|liquidtestnet|liquid):(\/\/)?/i;

/** Reduce a scanned payment URI to its bare address, dropping the scheme and any BIP21 query. */
export function stripAddressUri(input: string): string {
  const withoutScheme = input.trim().replace(ADDRESS_URI_SCHEME, '');
  return withoutScheme.split('?')[0].trim();
}

const PARAM_AMOUNT = 'amount';
const PARAM_LABEL = 'label';
const PARAM_MESSAGE = 'message';
const PARAM_LIGHTNING = 'lightning';
const PARAM_ASSET_ID = 'assetid';

export interface Bip21EncodeOptions {
  address: string;
  network: Bip21Network;
  amount?: number; // Amount in satoshis
  label?: string;
  message?: string;
  lightning?: string; // Lightning invoice for unified QR
  assetId?: string;
}

export interface Bip21DecodeResult {
  address: string;
  network: Bip21Network;
  amount?: number; // Amount in satoshis
  label?: string;
  message?: string;
  lightning?: string;
  assetId?: string;
}

export function encodeBip21(options: Bip21EncodeOptions): string {
  const { address, network, amount, label, message, lightning, assetId } = options;

  const scheme = network === Bip21Network.BITCOIN ? BITCOIN_SCHEME : LIQUID_SCHEME;
  const queryParams = new URLSearchParams();

  if (amount !== undefined && amount > 0) {
    const btcAmountStr = utilsService.format.satsAsBtcString(amount);
    queryParams.set(PARAM_AMOUNT, btcAmountStr);
  }

  if (label) {
    queryParams.set(PARAM_LABEL, label);
  }

  if (message) {
    queryParams.set(PARAM_MESSAGE, message);
  }

  if (lightning) {
    queryParams.set(PARAM_LIGHTNING, lightning);
  }

  if (assetId && network === Bip21Network.LIQUID) {
    queryParams.set(PARAM_ASSET_ID, assetId);
  }

  // Collapse to the bare address when there are no params: the scheme prefix is
  // only added once there is something to encode in the query string.
  const queryString = queryParams.toString();
  return queryString ? `${scheme}${address}?${queryString}` : address;
}

export function decodeBip21(uri: string): Bip21DecodeResult | null {
  try {
    let network: Bip21Network;
    let addressPart: string;

    const lower = uri.toLowerCase();

    if (lower.startsWith(BITCOIN_SCHEME)) {
      network = Bip21Network.BITCOIN;
      addressPart = uri.slice(BITCOIN_SCHEME.length);
    } else if (lower.startsWith(LIQUID_SCHEME)) {
      network = Bip21Network.LIQUID;
      addressPart = uri.slice(LIQUID_SCHEME.length);
    } else if (lower.startsWith(LIQUID_TESTNET_SCHEME)) {
      network = Bip21Network.LIQUID;
      addressPart = uri.slice(LIQUID_TESTNET_SCHEME.length);
    } else {
      // Plain address without scheme - could be either network
      // Return null, let caller handle plain addresses
      return null;
    }

    const [address, queryString] = addressPart.split('?');

    if (!address) {
      return null;
    }

    const result: Bip21DecodeResult = {
      address,
      network,
    };

    if (queryString) {
      const params = new URLSearchParams(queryString);

      const btcAmountStr = params.get(PARAM_AMOUNT);
      if (btcAmountStr) {
        const amount = utilsService.parse.rawToSmallestUnit(
          btcAmountStr,
          Asset.fromId(AssetId.BTC),
          DisplayUnit.BTC,
        );
        if (amount > 0) {
          result.amount = amount;
        }
      }

      const label = params.get(PARAM_LABEL);
      if (label) {
        result.label = label;
      }

      const message = params.get(PARAM_MESSAGE);
      if (message) {
        result.message = message;
      }

      const lightning = params.get(PARAM_LIGHTNING);
      if (lightning) {
        result.lightning = lightning;
      }

      const assetId = params.get(PARAM_ASSET_ID);
      if (assetId) {
        result.assetId = assetId;
      }
    }

    return result;
  } catch (error) {
    logger.error(LOG_TAG, 'Failed to decode URI:', error);
    return null;
  }
}

/**
 * The receive payload for the QR code. Liquid URIs always carry the asset ID (L-BTC included,
 * and GDK rejects a Liquid URI with an amount and no assetid), plus the amount once one is set.
 * Bitcoin collapses to the bare address until an amount is set. The on-screen text and copy
 * use the bare address, not this URI.
 *
 * @param amount Amount in satoshis
 * @returns Bare address, BIP21 URI, or empty string for empty input
 */
export function createReceiveUri(address: string, asset: Asset, amount?: number): string {
  if (!address) {
    return '';
  }

  const network = asset.isBTC() ? Bip21Network.BITCOIN : Bip21Network.LIQUID;

  return encodeBip21({
    address,
    network,
    amount,
    assetId: network === Bip21Network.LIQUID ? asset.toLiquidId() : undefined,
  });
}
