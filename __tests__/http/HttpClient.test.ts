/** Transport behaviour every HttpClient subclass relies on. */

import type { TFunction } from 'i18next';
import { HttpClient, HttpError, HttpTimeoutError } from '../../src/services/http/HttpClient';
import { isLocalizableError } from '../../src/services/errors/LocalizableError';
import { logger } from '../../src/utils/logger';

class TestClient extends HttpClient {
  constructor() {
    super('https://api.test', 'TestClient');
  }

  get(path: string, logPath?: string): Promise<unknown> {
    return this.request('GET', path, { logPath });
  }
}

function response(status: number, body: unknown, contentType = 'application/json') {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null),
    },
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

let fetchMock: jest.Mock;
const originalFetch = global.fetch;

beforeEach(() => {
  fetchMock = jest.fn();
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  global.fetch = originalFetch;
});

const client = new TestClient();

describe('HttpClient', () => {
  it('maps an aborted request to an HttpTimeoutError with status 0', async () => {
    const abortError = new Error('The operation was aborted');
    abortError.name = 'AbortError';
    fetchMock.mockRejectedValue(abortError);

    const failure = client.get('/slow');
    await expect(failure).rejects.toBeInstanceOf(HttpError);
    await expect(failure).rejects.toMatchObject({
      name: 'HttpTimeoutError',
      status: 0,
      message: 'Request timeout: GET /slow',
    });
  });

  it('logs and reports logPath instead of a path that carries a secret', async () => {
    const debug = jest.spyOn(logger, 'debug');
    const error = jest.spyOn(logger, 'error');
    fetchMock.mockResolvedValue(response(500, { error: 'boom' }));

    await expect(client.get('/swap/lnbc1secret', '/swap/<invoice>')).rejects.toBeInstanceOf(
      HttpError,
    );

    const logged = JSON.stringify([debug.mock.calls, error.mock.calls]);
    expect(logged).toContain('/swap/<invoice>');
    expect(logged).not.toContain('lnbc1secret');
  });

  // The raw message names the method and path; the user sees only the localized copy.
  it('localizes a timeout instead of exposing the request path', () => {
    const error = new HttpTimeoutError('Request timeout: POST /api/v1/auth/login/');
    const t = jest.fn((key: string) => key);

    expect(isLocalizableError(error)).toBe(true);
    expect(
      error.toLocalizedMessage({ t: t as unknown as TFunction, formatCrypto: jest.fn() }),
    ).toBe('errorRequestTimedOut');
  });

  // The guard runs before response.json(), so this is a typed error, not a parse failure.
  it('rejects a 2xx non-JSON body with the response status', async () => {
    fetchMock.mockResolvedValue(response(200, '<html>maintenance</html>', 'text/html'));

    await expect(client.get('/page')).rejects.toMatchObject({
      name: 'HttpError',
      status: 200,
      message: 'Unexpected response type: text/html',
    });
  });

  it('throws HttpError with the status and the body message on a non-2xx response', async () => {
    fetchMock.mockResolvedValue(response(401, { error: { message: 'unauthorized' } }));

    const failure = client.get('/private');
    await expect(failure).rejects.toBeInstanceOf(HttpError);
    await expect(failure).rejects.toMatchObject({ status: 401, message: 'unauthorized' });
  });
});
