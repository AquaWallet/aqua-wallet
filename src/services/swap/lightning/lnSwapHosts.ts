/**
 * Lightning swap host resolution.
 *
 * Every host the Lightning path talks to comes from the Ankara setup config's
 * `base_urls` block, resolved per swap kind and per network. Nothing here is
 * hardcoded, because the provider is chosen server-side: pointing the app at a
 * different provider is a config edit, not a release.
 *
 * Submarine and reverse are resolved independently and can legitimately name
 * different providers.
 */

import { featureFlagsService } from '../../settings/FeatureFlagsService';
import { SwapProviderError, SwapProviderErrorCode } from '../errors';
import { lwkService } from '../../lwk/LwkService';
import { LwkNetworkType } from '../../lwk/LwkTypes';
import { CURRENT_LN_PROVIDER_NAME, LnSwapKind } from './LnSwapTypes';

/** `base_urls` keys, per swap kind and network. */
const API_URL_KEYS: Record<LnSwapKind, Record<LwkNetworkType, string>> = {
  [LnSwapKind.SUBMARINE]: {
    [LwkNetworkType.MAINNET]: 'submarine-ln-swaps-mainnet',
    [LwkNetworkType.TESTNET]: 'submarine-ln-swaps-testnet',
  },
  [LnSwapKind.REVERSE]: {
    [LwkNetworkType.MAINNET]: 'reverse-ln-swaps-mainnet',
    [LwkNetworkType.TESTNET]: 'reverse-ln-swaps-testnet',
  },
};

/** `base_urls` keys carrying the provider's display name, per swap kind. */
const PROVIDER_NAME_KEYS: Record<LnSwapKind, string> = {
  [LnSwapKind.SUBMARINE]: 'submarine-ln-provider-name',
  [LnSwapKind.REVERSE]: 'reverse-ln-provider-name',
};

/** The one network notion the app has, set once during startup. */
function currentNetwork(): LwkNetworkType {
  return lwkService.getNetworkType();
}

/**
 * REST base URL for this swap kind, or undefined when unconfigured.
 *
 * The value already carries the API version path, and clients append
 * `/swap/...` to it; nothing is added here.
 */
export function getLnSwapApiUrl(kind: LnSwapKind): string | undefined {
  return featureFlagsService.getRemoteBaseUrl(API_URL_KEYS[kind][currentNetwork()]);
}

/**
 * WebSocket URL derived from the REST base URL.
 *
 * The config carries only HTTP bases, so the scheme is swapped and `/ws` is
 * appended to the whole path - the version segment has to survive, since the
 * server mounts the socket under it.
 */
export function deriveLnSwapWsUrl(apiUrl: string): string {
  const withoutTrailingSlash = apiUrl.replace(/\/+$/, '');
  const wsBase = withoutTrailingSlash.replace(/^http(s?):\/\//, (_match, secure) =>
    secure ? 'wss://' : 'ws://',
  );
  return `${wsBase}/ws`;
}

/**
 * REST base URL for this swap kind, or a service-unavailable error.
 *
 * For callers that cannot act without a host. An unconfigured direction means
 * the provider has not published one, and guessing would send a swap somewhere
 * nobody chose.
 */
export function requireLnSwapApiUrl(kind: LnSwapKind): string {
  const apiUrl = getLnSwapApiUrl(kind);
  if (apiUrl === undefined) {
    throw new SwapProviderError({
      code: SwapProviderErrorCode.SERVICE_UNAVAILABLE,
      message: `No Lightning swap host configured for ${kind}`,
    });
  }
  return apiUrl;
}

/** WebSocket URL for this swap kind, or undefined when unconfigured. */
export function getLnSwapWsUrl(kind: LnSwapKind): string | undefined {
  const apiUrl = getLnSwapApiUrl(kind);
  return apiUrl === undefined ? undefined : deriveLnSwapWsUrl(apiUrl);
}

/**
 * Provider name for this swap kind, for display.
 *
 * Names the CURRENT provider only. History must not use this - a swap keeps
 * the name of whoever served it, read from the URL stored on the swap.
 */
export function getLnProviderName(kind: LnSwapKind): string {
  return featureFlagsService.getRemoteBaseUrl(PROVIDER_NAME_KEYS[kind]) ?? CURRENT_LN_PROVIDER_NAME;
}
