/**
 * The transport boundary: only a rejection from `fetch` itself means the request never
 * reached the server, which is what lets callers separate "you are offline" from
 * "the provider said no".
 */

import {
  NetworkUnavailableError,
  fetchOrThrowNetworkUnavailable,
} from '../../src/services/errors/NetworkUnavailableError';

const originalFetch = global.fetch;
const originalXhr = global.XMLHttpRequest;

afterEach(() => {
  global.fetch = originalFetch;
  global.XMLHttpRequest = originalXhr;
});

// whatwg-fetch is React Native's dependency, not ours, so it is resolved from react-native to
// load the same patched copy the app bundles.
function loadReactNativeFetchPolyfill(): typeof fetch {
  const polyfillPath = require.resolve('whatwg-fetch', {
    paths: [require.resolve('react-native/package.json')],
  });
  return jest.requireActual<{ fetch: typeof fetch }>(polyfillPath).fetch;
}

class StatusZeroXhr {
  status = 0;
  statusText = '';
  response = '';
  responseURL = '';
  onload: (() => void) | null = null;
  open(): void {}
  setRequestHeader(): void {}
  getAllResponseHeaders(): string {
    return '';
  }
  send(): void {
    this.onload?.();
  }
}

describe('fetchOrThrowNetworkUnavailable', () => {
  it('converts a transport failure into a NetworkUnavailableError', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('Network request failed'));

    await expect(
      fetchOrThrowNetworkUnavailable('https://x.test', {}, 'GET /y'),
    ).rejects.toBeInstanceOf(NetworkUnavailableError);
  });

  it('converts a response that loads with status 0 into a NetworkUnavailableError', async () => {
    global.XMLHttpRequest = StatusZeroXhr as unknown as typeof XMLHttpRequest;
    global.fetch = loadReactNativeFetchPolyfill();

    await expect(
      fetchOrThrowNetworkUnavailable('https://x.test', {}, 'GET /y'),
    ).rejects.toBeInstanceOf(NetworkUnavailableError);
  });

  it('re-throws an AbortError so caller-owned timeout handling still sees it', async () => {
    const abort = new Error('Aborted');
    abort.name = 'AbortError';
    global.fetch = jest.fn().mockRejectedValue(abort);

    await expect(fetchOrThrowNetworkUnavailable('https://x.test', {}, 'GET /y')).rejects.toBe(
      abort,
    );
  });
});
