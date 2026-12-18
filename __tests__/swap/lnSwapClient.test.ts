jest.mock('../../src/services/swap/lightning/lnSwapHosts', () => ({
  requireLnSwapApiUrl: () => 'https://configured.test/v2',
}));

import {
  getLnSwapClient,
  getLnSwapClientForHost,
  resetLnSwapClient,
} from '../../src/services/swap/lightning/LnSwapClient';
import { LnSwapKind } from '../../src/services/swap/lightning/LnSwapTypes';

const jsonResponse = (body: unknown) => ({
  ok: true,
  status: 200,
  headers: { get: () => 'application/json' },
  json: async () => body,
  text: async () => JSON.stringify(body),
});

let fetchMock: jest.Mock;
const requestedUrl = (call = 0): string => String(fetchMock.mock.calls[call][0]);

beforeEach(() => {
  resetLnSwapClient();
  fetchMock = jest.fn(async () => jsonResponse({}));
  (globalThis as { fetch: unknown }).fetch = fetchMock;
});

describe('LnSwapClient hosts', () => {
  it('asks the host the config names for its direction', async () => {
    await getLnSwapClient(LnSwapKind.SUBMARINE).getSwapStatus('abc');

    expect(requestedUrl()).toBe('https://configured.test/v2/swap/abc');
  });

  it('a pinned client asks the host it was given, and is shared per host and direction', async () => {
    const pinned = getLnSwapClientForHost(LnSwapKind.SUBMARINE, 'https://old.test/v2');

    expect(getLnSwapClientForHost(LnSwapKind.SUBMARINE, 'https://old.test/v2')).toBe(pinned);
    expect(getLnSwapClientForHost(LnSwapKind.REVERSE, 'https://old.test/v2')).not.toBe(pinned);
    expect(getLnSwapClient(LnSwapKind.SUBMARINE)).not.toBe(pinned);

    await pinned.getSwapStatus('abc');
    expect(requestedUrl()).toBe('https://old.test/v2/swap/abc');
  });

  it('resetLnSwapClient forgets configured and pinned clients alike', () => {
    const configured = getLnSwapClient(LnSwapKind.SUBMARINE);
    const pinned = getLnSwapClientForHost(LnSwapKind.SUBMARINE, 'https://old.test/v2');

    resetLnSwapClient();

    expect(getLnSwapClient(LnSwapKind.SUBMARINE)).not.toBe(configured);
    expect(getLnSwapClientForHost(LnSwapKind.SUBMARINE, 'https://old.test/v2')).not.toBe(pinned);
  });
});

describe('LnSwapClient pairs', () => {
  it('reads the pair nested under its own direction', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ 'L-BTC': { BTC: { limits: { minimal: 1000 } } } }));

    expect(await getLnSwapClient(LnSwapKind.SUBMARINE).getPairInfo()).toEqual({
      limits: { minimal: 1000 },
    });
    expect(requestedUrl()).toBe('https://configured.test/v2/swap/submarine');
  });

  it('caches an absent pair for the TTL too, so a host without the pair is not asked every call', async () => {
    const client = getLnSwapClient(LnSwapKind.REVERSE);

    expect(await client.getPairInfo()).toBeNull();
    expect(await client.getPairInfo()).toBeNull();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestedUrl()).toBe('https://configured.test/v2/swap/reverse');
  });
});
