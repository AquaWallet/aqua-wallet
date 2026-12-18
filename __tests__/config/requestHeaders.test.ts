/**
 * The Experimental Features secret rides on every request to a JAN3 backend
 * and on nothing else: a third-party client opts out of the whole JAN3 header
 * set.
 */

import {
  AnkaraEnvironment,
  setAnkaraEnvironment,
  setCustomRequestHeader,
} from '../../src/config/ankaraConfig';
import { CUSTOM_REQUEST_HEADER_NAME, getAnkaraRequestHeaders } from '../../src/config/urls';
import { AnkaraHttpClient } from '../../src/services/ankara/AnkaraHttpClient';
import { HttpClient } from '../../src/services/http/HttpClient';

const SECRET = 'paste-me-from-1password';

class Jan3ProbeClient extends AnkaraHttpClient {
  constructor() {
    super('Probe');
  }

  ping(): Promise<unknown> {
    return this.request('GET', '/ping');
  }
}

class ThirdPartyProbeClient extends HttpClient {
  constructor() {
    super('https://probe.test', 'Probe');
  }

  ping(): Promise<unknown> {
    return this.request('GET', '/ping');
  }
}

function jsonResponse() {
  return {
    ok: true,
    status: 200,
    headers: { get: (name: string) => (name === 'content-type' ? 'application/json' : null) },
    json: async () => ({}),
    text: async () => '{}',
  };
}

let fetchMock: jest.Mock;
const originalFetch = global.fetch;

beforeEach(() => {
  fetchMock = jest.fn(async () => jsonResponse());
  global.fetch = fetchMock as unknown as typeof fetch;
  setAnkaraEnvironment(AnkaraEnvironment.PROD);
  setCustomRequestHeader(null);
});

afterEach(() => {
  global.fetch = originalFetch;
  setCustomRequestHeader(null);
});

function sentHeaders(): Record<string, string> {
  const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return init.headers as Record<string, string>;
}

describe('getAnkaraRequestHeaders', () => {
  it('adds the custom header only while a value is set', () => {
    expect(getAnkaraRequestHeaders()).not.toHaveProperty(CUSTOM_REQUEST_HEADER_NAME);

    setCustomRequestHeader(SECRET);
    expect(getAnkaraRequestHeaders({ Accept: 'application/json' })).toEqual({
      Accept: 'application/json',
      [CUSTOM_REQUEST_HEADER_NAME]: SECRET,
    });

    setCustomRequestHeader('');
    expect(getAnkaraRequestHeaders()).not.toHaveProperty(CUSTOM_REQUEST_HEADER_NAME);
  });

  it('keeps the dev tunnel header alongside the custom one', () => {
    setAnkaraEnvironment(AnkaraEnvironment.LOCAL);
    setCustomRequestHeader(SECRET);
    expect(getAnkaraRequestHeaders()).toEqual({
      'ngrok-skip-browser-warning': 'true',
      [CUSTOM_REQUEST_HEADER_NAME]: SECRET,
    });
  });
});

describe('AnkaraHttpClient', () => {
  it('sends the custom header to a JAN3 backend', async () => {
    setCustomRequestHeader(SECRET);
    await new Jan3ProbeClient().ping();
    expect(sentHeaders()[CUSTOM_REQUEST_HEADER_NAME]).toBe(SECRET);
  });

  it('withholds every JAN3 header from a third-party host', async () => {
    setAnkaraEnvironment(AnkaraEnvironment.LOCAL);
    setCustomRequestHeader(SECRET);
    await new ThirdPartyProbeClient().ping();
    expect(sentHeaders()).toEqual({ Accept: 'application/json' });
  });
});
