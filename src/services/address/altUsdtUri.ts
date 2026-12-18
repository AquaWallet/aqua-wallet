/** Decodes TRON and EIP-681 USDT payment URIs (ETH, BSC, Polygon). */

import { Asset, AssetId } from '../wallet/types';
import { utilsService } from '../utils/UtilsService';
import { DisplayUnit } from '../utils/units';
import { ETHEREUM_URI_SCHEME, isEthAddress, isTronAddress, TRON_URI_SCHEME } from './patterns';
import type { ParsedAddress } from './types';

const EIP681_TRANSFER = 'transfer';
/** EIP-681 leaves a URI without `@<chainId>` to the wallet's current network; ours is mainnet. */
const EIP681_DEFAULT_CHAIN_ID = '1';

const PARAM_AMOUNT = 'amount';
const PARAM_RECIPIENT = 'address';
const PARAM_UINT256 = 'uint256';
// Native coin in wei, not USDt.
const PARAM_VALUE = 'value';

interface Eip681UsdtChain {
  assetId: AssetId;
  contract: string;
  decimals: number;
}

const EIP681_USDT_CHAINS: ReadonlyMap<string, Eip681UsdtChain> = new Map([
  [
    '1',
    {
      assetId: AssetId.USDT_ETH,
      contract: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
      decimals: 6,
    },
  ],
  [
    '56',
    {
      assetId: AssetId.USDT_BEP,
      contract: '0x55d398326f99059fF775485246999027B3197955',
      decimals: 18,
    },
  ],
  [
    '137',
    {
      assetId: AssetId.USDT_POL,
      contract: '0xc2132D05D31c914a87C6611C10748AEb04B58e8F',
      decimals: 6,
    },
  ],
]);

const DECIMAL_AMOUNT = /^\d+(\.\d+)?$/;
// URLSearchParams decodes a literal `+` as a space, so `3.878e+7` arrives as `3.878e 7`.
const UINT256_AMOUNT = /^(\d+|\d+(\.\d+)?e[+ ]?\d+)$/i;

// Limit amounts to reduce precision loss during floating-point conversions.
const MAX_EXACT_URI_AMOUNT = 2 ** 51;

export type AltUsdtUriDecodeResult =
  | { kind: 'notAltUsdtUri' }
  | { kind: 'invalid' }
  | { kind: 'ok'; parsed: ParsedAddress };

export function decodeAltUsdtUri(uri: string): AltUsdtUriDecodeResult {
  const lower = uri.toLowerCase();
  try {
    if (lower.startsWith(TRON_URI_SCHEME)) {
      return decodeTronUri(uri.slice(TRON_URI_SCHEME.length));
    }
    if (lower.startsWith(ETHEREUM_URI_SCHEME)) {
      return decodeEip681Uri(uri.slice(ETHEREUM_URI_SCHEME.length));
    }
  } catch {
    return { kind: 'invalid' };
  }
  return { kind: 'notAltUsdtUri' };
}

function decodeTronUri(body: string): AltUsdtUriDecodeResult {
  const [address, queryString] = splitQuery(body);
  if (!isTronAddress(address)) {
    return { kind: 'invalid' };
  }
  return withDecimalAmount(address, AssetId.USDT_TRX, new URLSearchParams(queryString));
}

function withDecimalAmount(
  address: string,
  assetId: AssetId,
  params: URLSearchParams,
): AltUsdtUriDecodeResult {
  const amount = params.get(PARAM_AMOUNT) || undefined;
  if (amount === undefined) {
    return withAmount(address, assetId);
  }
  const asset = Asset.fromId(assetId);
  const [, fraction = ''] = amount.split('.');
  // Finer than the asset's precision is rejected, never rounded; `uint256` rounds instead.
  if (!DECIMAL_AMOUNT.test(amount) || stripTrailingZeros(fraction).length > asset.precision) {
    return { kind: 'invalid' };
  }
  return withAmount(
    address,
    asset.id,
    utilsService.parse.rawToSmallestUnit(amount, asset, DisplayUnit.BTC),
  );
}

function decodeEip681Uri(body: string): AltUsdtUriDecodeResult {
  const [path, queryString] = splitQuery(body);
  const pathSegments = path.split('/');
  const [target, functionName] = pathSegments;
  const targetParts = target.split('@');
  const [targetAddress, explicitChainId] = targetParts;
  if (pathSegments.length > 2 || targetParts.length > 2) {
    return { kind: 'invalid' };
  }
  if (functionName === undefined) {
    return decodeRecipientUri(targetAddress, explicitChainId, queryString);
  }

  const chain = EIP681_USDT_CHAINS.get(explicitChainId ?? EIP681_DEFAULT_CHAIN_ID);
  if (
    !chain ||
    targetAddress.toLowerCase() !== chain.contract.toLowerCase() ||
    functionName !== EIP681_TRANSFER
  ) {
    return { kind: 'invalid' };
  }

  const params = new URLSearchParams(queryString);
  const recipient = params.get(PARAM_RECIPIENT) ?? '';
  if (!isEthAddress(recipient)) {
    return { kind: 'invalid' };
  }

  const baseUnits = params.get(PARAM_UINT256);
  if (!baseUnits) {
    return withAmount(recipient, chain.assetId);
  }
  if (!UINT256_AMOUNT.test(baseUnits)) {
    return { kind: 'invalid' };
  }
  const baseUnitsValue = Number(baseUnits.replace(' ', '+'));
  const amount = utilsService.units.convertToSmallestUnit(
    utilsService.units.smallestUnitToValue(baseUnitsValue, chain.decimals),
    Asset.fromId(chain.assetId),
    DisplayUnit.BTC,
  );
  // A positive amount below half a unit would otherwise read as "no amount".
  if (!Number.isInteger(baseUnitsValue) || (amount === 0 && baseUnitsValue !== 0)) {
    return { kind: 'invalid' };
  }
  return withAmount(recipient, chain.assetId, amount);
}

function decodeRecipientUri(
  recipient: string,
  explicitChainId: string | undefined,
  queryString: string,
): AltUsdtUriDecodeResult {
  const params = new URLSearchParams(queryString);
  const assetId = EIP681_USDT_CHAINS.get(explicitChainId ?? EIP681_DEFAULT_CHAIN_ID)?.assetId;
  if (
    !assetId ||
    !isEthAddress(recipient) ||
    isUsdtContract(recipient) ||
    params.has(PARAM_VALUE)
  ) {
    return { kind: 'invalid' };
  }
  const result = withDecimalAmount(recipient, assetId, params);
  if (result.kind !== 'ok' || explicitChainId !== undefined) {
    return result;
  }
  // Without `@<chainId>` any 0x network fits, so the user picks one, as for a bare address.
  const ambiguousAssetIds = [...EIP681_USDT_CHAINS.values()].map(chain => chain.assetId);
  return { kind: 'ok', parsed: { ...result.parsed, ambiguousAssetIds } };
}

function isUsdtContract(address: string): boolean {
  return [...EIP681_USDT_CHAINS.values()].some(
    chain => chain.contract.toLowerCase() === address.toLowerCase(),
  );
}

function withAmount(address: string, assetId: AssetId, amount = 0): AltUsdtUriDecodeResult {
  if (amount >= MAX_EXACT_URI_AMOUNT) {
    return { kind: 'invalid' };
  }
  return { kind: 'ok', parsed: { address, assetId, ...(amount > 0 ? { amount } : {}) } };
}

function stripTrailingZeros(digits: string): string {
  return digits.replace(/0+$/, '');
}

function splitQuery(body: string): [string, string] {
  const index = body.indexOf('?');
  return index === -1 ? [body, ''] : [body.slice(0, index), body.slice(index + 1)];
}
