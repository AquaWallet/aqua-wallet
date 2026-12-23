import { decodeBip21 } from '../address/bip21';
import { hasLightningScheme, stripLightningScheme } from '../address/lightningUri';
import { Asset, AssetId } from '../wallet/types';

/** Max levels of aqua:// unwrapping allowed. 4 means up to 4 nested aqua:// wrappers. */
const MAX_RECURSION_DEPTH = 4;

export interface DeepLinkResult {
  assetId: AssetId;
  payload: string;
  assetAutoDetected?: boolean;
}

/**
 * Parse a deep link URL into an asset + payload pair.
 *
 * Schemes:
 * - `bitcoin:` → full URI preserved (so BIP21 amount/label/message survive)
 * - `liquidnetwork:` → full URI preserved, `assetAutoDetected: true`. `assetId` is the managed
 *   asset its `assetid` names, else an L-BTC placeholder (SendAssetScreen offers the Liquid picker).
 * - `lightning:` → scheme (and optional `//`) stripped, payload is the bare invoice
 * - `aqua:` → scheme (and optional `//`) stripped, remainder re-parsed recursively
 *
 * Detection is case-insensitive; payload preserves the original case — Lightning
 * invoices and Liquid addresses are case-sensitive.
 *
 * Returns `null` for unknown or malformed URLs, or when recursion exceeds MAX_RECURSION_DEPTH.
 */
export function processDeepLinkUrl(url: string, depth = 0): DeepLinkResult | null {
  if (depth > MAX_RECURSION_DEPTH) return null;

  const trimmed = url.trim();
  if (trimmed.length === 0) return null;

  const lower = trimmed.toLowerCase();

  if (lower.startsWith('aqua:')) {
    let rest = trimmed.substring('aqua:'.length);
    if (rest.startsWith('//')) rest = rest.substring(2);
    return processDeepLinkUrl(rest, depth + 1);
  }

  if (hasLightningScheme(trimmed)) {
    const payload = stripLightningScheme(trimmed);
    if (payload.length === 0) return null;
    return { assetId: AssetId.LIGHTNING, payload };
  }

  if (lower.startsWith('bitcoin:')) {
    if (trimmed.length === 'bitcoin:'.length) return null;
    return { assetId: AssetId.BTC, payload: trimmed };
  }

  if (lower.startsWith('liquidnetwork:')) {
    if (trimmed.length === 'liquidnetwork:'.length) return null;
    return { assetId: declaredLiquidAssetId(trimmed), payload: trimmed, assetAutoDetected: true };
  }

  return null;
}

function declaredLiquidAssetId(uri: string): AssetId {
  const liquidId = decodeBip21(uri)?.assetId;
  const declared = liquidId ? Asset.fromLiquidId(liquidId).id : AssetId.UNKNOWN;
  return declared === AssetId.UNKNOWN ? AssetId.LBTC : declared;
}
