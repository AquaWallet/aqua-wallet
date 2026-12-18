/**
 * Lightning swap host resolution: every host comes from the Ankara setup
 * config, per swap kind and network, and an absent host must read as absent
 * rather than as a guess.
 */

import {
  CURRENT_LN_PROVIDER_NAME,
  LnSwapKind,
} from '../../src/services/swap/lightning/LnSwapTypes';
import { LwkNetworkType } from '../../src/services/lwk/LwkTypes';

const mockGetRemoteBaseUrl = jest.fn<string | undefined, [string]>();
const mockGetNetworkType = jest.fn<LwkNetworkType, []>();

jest.mock('../../src/services/settings/FeatureFlagsService', () => ({
  featureFlagsService: {
    getRemoteBaseUrl: (key: string) => mockGetRemoteBaseUrl(key),
  },
}));

jest.mock('../../src/services/lwk/LwkService', () => ({
  lwkService: {
    getNetworkType: () => mockGetNetworkType(),
  },
}));

import {
  getLnSwapApiUrl,
  getLnSwapWsUrl,
  deriveLnSwapWsUrl,
  getLnProviderName,
} from '../../src/services/swap/lightning/lnSwapHosts';

const INDRA = 'https://indra.aquabtc.com/v2';

beforeEach(() => {
  mockGetRemoteBaseUrl.mockReset();
  mockGetNetworkType.mockReset();
  mockGetNetworkType.mockReturnValue(LwkNetworkType.MAINNET);
});

describe('getLnSwapApiUrl', () => {
  it.each([
    [LnSwapKind.SUBMARINE, LwkNetworkType.MAINNET, 'submarine-ln-swaps-mainnet'],
    [LnSwapKind.SUBMARINE, LwkNetworkType.TESTNET, 'submarine-ln-swaps-testnet'],
    [LnSwapKind.REVERSE, LwkNetworkType.MAINNET, 'reverse-ln-swaps-mainnet'],
    [LnSwapKind.REVERSE, LwkNetworkType.TESTNET, 'reverse-ln-swaps-testnet'],
  ])('reads %s on %s from %s', (kind, network, expectedKey) => {
    mockGetNetworkType.mockReturnValue(network);
    mockGetRemoteBaseUrl.mockImplementation(key => (key === expectedKey ? INDRA : undefined));

    expect(getLnSwapApiUrl(kind)).toBe(INDRA);
    expect(mockGetRemoteBaseUrl).toHaveBeenCalledWith(expectedKey);
  });

  it('resolves the two directions independently, as production serves them', () => {
    mockGetRemoteBaseUrl.mockImplementation(key =>
      key === 'submarine-ln-swaps-mainnet' ? INDRA : 'https://boltz-clone.com',
    );

    expect(getLnSwapApiUrl(LnSwapKind.SUBMARINE)).toBe(INDRA);
    expect(getLnSwapApiUrl(LnSwapKind.REVERSE)).toBe('https://boltz-clone.com');
  });

  it('is undefined when the key is absent, never a fallback host', () => {
    // Empty values are absent too, but that is the config reader's rule, not
    // this resolver's - asserting it here would only exercise the mock.
    mockGetRemoteBaseUrl.mockReturnValue(undefined);
    expect(getLnSwapApiUrl(LnSwapKind.SUBMARINE)).toBeUndefined();
  });
});

describe('deriveLnSwapWsUrl', () => {
  it('keeps the version segment, which the socket is mounted under', () => {
    expect(deriveLnSwapWsUrl(INDRA)).toBe('wss://indra.aquabtc.com/v2/ws');
  });

  it('tolerates a trailing slash without doubling it', () => {
    expect(deriveLnSwapWsUrl(`${INDRA}/`)).toBe('wss://indra.aquabtc.com/v2/ws');
  });

  it('maps http to ws and https to wss', () => {
    expect(deriveLnSwapWsUrl('http://localhost:9001/v2')).toBe('ws://localhost:9001/v2/ws');
    expect(deriveLnSwapWsUrl('https://localhost:9001/v2')).toBe('wss://localhost:9001/v2/ws');
  });

  it('handles a host with no path', () => {
    expect(deriveLnSwapWsUrl('https://example.com')).toBe('wss://example.com/ws');
  });
});

describe('getLnSwapWsUrl', () => {
  it('is undefined when no host is configured, so nothing tries to connect', () => {
    mockGetRemoteBaseUrl.mockReturnValue(undefined);
    expect(getLnSwapWsUrl(LnSwapKind.SUBMARINE)).toBeUndefined();
  });
});

describe('getLnProviderName', () => {
  it('prefers the configured name over the compiled-in one', () => {
    mockGetRemoteBaseUrl.mockImplementation(key =>
      key === 'submarine-ln-provider-name' ? 'SatsRouting' : undefined,
    );
    expect(getLnProviderName(LnSwapKind.SUBMARINE)).toBe('SatsRouting');
  });

  it('falls back when the config has not loaded or omits the name', () => {
    mockGetRemoteBaseUrl.mockReturnValue(undefined);
    expect(getLnProviderName(LnSwapKind.REVERSE)).toBe(CURRENT_LN_PROVIDER_NAME);
  });
});
