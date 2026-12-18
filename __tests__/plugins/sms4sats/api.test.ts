import {
  getSms4SatsApi,
  normalizeSms4SatsError,
  normalizeSms4SatsQuoteError,
  resetSms4SatsApi,
  Sms4SatsHttpError,
} from '../../../src/plugins/sms4sats/api';
import { sms4SatsSnapshot as snapshot } from '../../kit/models';

import { t } from '../../../src/i18n';

describe('SMS4Sats v2 HTTP contract', () => {
  const fetchMock = jest.fn();
  function respond(body: unknown, status = 200, retryAfter: string | null = null) {
    fetchMock.mockResolvedValueOnce({
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (key: string) => (key === 'retry-after' ? retryAfter : 'application/json') },
      text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    });
  }
  beforeEach(() => {
    jest.clearAllMocks();
    fetchMock.mockReset();
    resetSms4SatsApi();
    global.fetch = fetchMock;
  });
  afterEach(() => jest.useRealTimers());

  it('uses v2 country IDs directly, including auto', async () => {
    respond({
      countries: [
        { id: 'auto', name: 'Auto-select' },
        { id: '151', name: 'United States' },
      ],
    });
    expect(await getSms4SatsApi().getCountries()).toEqual([
      { id: 'auto', name: 'Auto-select' },
      { id: '151', name: 'United States' },
    ]);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.sms4sats.com/v2/receive-sms/countries');
  });
  it('reads catalog service codes and posts quotes without creating an order', async () => {
    respond({ services: [{ code: 'tg', name: 'Telegram' }] });
    expect(await getSms4SatsApi().getCatalog('auto')).toEqual([{ code: 'tg', name: 'Telegram' }]);
    expect(fetchMock.mock.calls[0][0]).toContain('catalog?country=auto');
    respond({ priceSats: 350, availability: 3, country: '151' });
    expect((await getSms4SatsApi().getQuote('auto', 'tg')).priceSats).toBe(350);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({
      method: 'POST',
      body: '{"country":"auto","service":"tg"}',
    });
  });
  it('uses exactly the same idempotency key and body when retrying creation', async () => {
    const body = { country: 'auto', service: 'tg' };
    const key = '17165eb7-d770-4a21-abd4-90295ac15252';
    respond({ error: 'IDEMPOTENCY_IN_PROGRESS' }, 409);
    await expect(getSms4SatsApi().createOrder(body, key)).rejects.toMatchObject({
      code: 'IDEMPOTENCY_IN_PROGRESS',
    });
    respond(
      {
        orderId: 'order-1',
        invoice: 'invoice',
        accessToken: 'token',
        priceSats: 350,
        status: 'pending_payment',
      },
      201,
    );
    await getSms4SatsApi().createOrder(body, key);
    expect(fetchMock.mock.calls[0][1].body).toBe(fetchMock.mock.calls[1][1].body);
    expect(fetchMock.mock.calls[1][1].headers['Idempotency-Key']).toBe(key);
  });
  it.each(['pending_payment', 'cancelled', 'expired', 'completed', 'release_pending'])(
    'accepts a creation replay with %s status',
    async status => {
      respond({
        orderId: 'order-1',
        invoice: 'invoice',
        accessToken: 'token',
        priceSats: 350,
        status,
      });
      expect(
        await getSms4SatsApi().createOrder({ country: 'auto', service: 'tg' }, 'key'),
      ).toMatchObject({ status });
    },
  );
  it('rejects a successful creation response that is missing its access token', async () => {
    respond({ status: 'pending_payment', orderId: 'order-1', invoice: 'invoice', priceSats: 350 });
    await expect(
      getSms4SatsApi().createOrder({ country: 'auto', service: 'lf' }, 'key'),
    ).rejects.toMatchObject({
      status: 502,
      code: 'INVALID_RESPONSE',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('authenticates poll and POST cancel using headers and preserves leading zeroes in codes', async () => {
    const data = {
      ...snapshot(),
      status: undefined,
      orderStatus: 'code_received',
      phoneNumber: '+123',
      messages: [{ id: 'message-1', code: '001234' }],
    };
    respond(data);
    expect((await getSms4SatsApi().getOrder('order-1', 'secret')).messages[0].code).toBe('001234');
    respond(snapshot('cancelling'));
    await getSms4SatsApi().cancelOrder('order-1', 'secret');
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://api.sms4sats.com/v2/receive-sms/orders/order-1/cancel',
    );
    expect(fetchMock.mock.calls[1][1]).toMatchObject({
      method: 'POST',
      headers: { Authorization: 'Bearer secret' },
    });
    expect(fetchMock.mock.calls[0][0]).not.toContain('secret');
  });
  it('honors a plaintext 429 and retains its retry delay', async () => {
    respond('Too many requests', 429, '12');
    await expect(getSms4SatsApi().getCountries()).rejects.toMatchObject({
      status: 429,
      retryAfterMs: 12000,
    });
  });
  it('reads allocated-country metadata from both polling and cancellation without changing the country ID', async () => {
    const metadata = {
      country: '39',
      countryName: 'Argentina',
      countryCallingCode: '+54',
      countryIsoCode: 'AR',
    };
    respond({ ...snapshot('waiting_for_sms'), ...metadata, phoneNumber: '5491123456789' });
    expect(await getSms4SatsApi().getOrder('order-1', 'secret')).toMatchObject(metadata);
    respond({ ...snapshot('cancelled'), ...metadata, phoneNumber: '5491123456789' });
    expect(await getSms4SatsApi().cancelOrder('order-1', 'secret')).toMatchObject(metadata);
  });
  it.each([
    {},
    { countryName: null, countryCallingCode: null, countryIsoCode: null },
    { countryName: 39, countryCallingCode: 54, countryIsoCode: ['AR'] },
    { countryName: ' ', countryCallingCode: '54', countryIsoCode: 'Argentina' },
  ])(
    'keeps absent or invalid display metadata from interrupting order polling: %p',
    async metadata => {
      respond({ ...snapshot(), ...metadata });
      expect(await getSms4SatsApi().getOrder('order-1', 'secret')).toMatchObject({
        status: 'pending_payment',
        countryName: null,
        countryCallingCode: null,
        countryIsoCode: null,
      });
    },
  );
  it('retains a known calling code when the server cannot resolve the country', async () => {
    respond({
      ...snapshot('waiting_for_sms'),
      countryName: null,
      countryCallingCode: '+1',
      countryIsoCode: null,
    });
    expect(await getSms4SatsApi().getOrder('order-1', 'secret')).toMatchObject({
      countryName: null,
      countryCallingCode: '+1',
      countryIsoCode: null,
    });
  });
  it('accepts live v2 snapshots that omit empty messages before payment and after cancellation', async () => {
    const { messages: _messages, ...minimal } = snapshot();
    respond(minimal);
    expect((await getSms4SatsApi().getOrder('order-1', 'secret')).messages).toEqual([]);
    respond({
      ...minimal,
      status: 'cancelled',
      cancellation: { eligible: false, availableAt: null },
    });
    expect(await getSms4SatsApi().cancelOrder('order-1', 'secret')).toMatchObject({
      status: 'cancelled',
      messages: [],
    });
    respond({ ...minimal, messages: 'invalid' });
    await expect(getSms4SatsApi().getOrder('order-1', 'secret')).rejects.toThrow();
  });
  it('fails closed on malformed price and wrong-order responses', async () => {
    respond({ priceSats: '350', availability: 1, country: '151' });
    await expect(getSms4SatsApi().getQuote('auto', 'tg')).rejects.toBeInstanceOf(Sms4SatsHttpError);
    respond({ ...snapshot(), orderId: 'different-order' });
    await expect(getSms4SatsApi().getOrder('order-1', 'secret')).rejects.toThrow();
  });
  it('keeps invoice/token content out of normalized errors', () => {
    expect(normalizeSms4SatsError(new Error('private-invoice private-token'))).toBe(
      t('sms4satsRequestFailed'),
    );
  });
  it('describes quote failures without claiming an order or payment exists', () => {
    expect(normalizeSms4SatsQuoteError(new Sms4SatsHttpError(503, 'HTTP_ERROR'))).toBe(
      t('sms4satsQuoteUnavailable'),
    );
    expect(normalizeSms4SatsQuoteError(new Sms4SatsHttpError(429, 'HTTP_ERROR'))).toBe(
      t('sms4satsQuoteRateLimited'),
    );
    expect(normalizeSms4SatsQuoteError(new Sms4SatsHttpError(409, 'UNAVAILABLE'))).toBe(
      t('sms4satsServiceUnavailable'),
    );
    expect(normalizeSms4SatsQuoteError(new Error('private-invoice private-token'))).toBe(
      t('sms4satsRequestFailed'),
    );
  });
  it('automatically recovers a transient quote failure without creating orders', async () => {
    jest.useFakeTimers();
    respond({ error: 'UPSTREAM_ERROR' }, 503);
    respond({ priceSats: 100, availability: 4, country: '6' });
    const quote = getSms4SatsApi().getQuote('auto', 'lf');
    await jest.advanceTimersByTimeAsync(500);
    expect(await quote).toMatchObject({ priceSats: 100 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.every(([url]) => url.endsWith('/quote'))).toBe(true);
  });
  it('honors Retry-After before automatically retrying a rate-limited quote', async () => {
    jest.useFakeTimers();
    respond({ error: 'RATE_LIMITED' }, 429, '2');
    respond({ priceSats: 100, availability: 4, country: '6' });
    const quote = getSms4SatsApi().getQuote('auto', 'lf');
    await jest.advanceTimersByTimeAsync(1999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect((await quote).priceSats).toBe(100);
  });
  it('recovers a timeout automatically', async () => {
    jest.useFakeTimers();
    fetchMock.mockRejectedValueOnce(Object.assign(new Error('timeout'), { name: 'AbortError' }));
    respond({ priceSats: 100, availability: 4, country: '6' });
    const quote = getSms4SatsApi().getQuote('auto', 'lf');
    await jest.advanceTimersByTimeAsync(500);
    expect((await quote).priceSats).toBe(100);
  });
  it('recovers a transport failure automatically', async () => {
    jest.useFakeTimers();
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    respond({ priceSats: 100, availability: 4, country: '6' });
    const quote = getSms4SatsApi().getQuote('auto', 'lf');
    await jest.advanceTimersByTimeAsync(500);
    expect((await quote).priceSats).toBe(100);
  });
  it('stops a quote retry when the caller cancels it', async () => {
    jest.useFakeTimers();
    const controller = new AbortController();
    respond({ error: 'UPSTREAM_ERROR' }, 503);
    const result = getSms4SatsApi()
      .getQuote('auto', 'lf', controller.signal)
      .catch(error => error);
    await jest.advanceTimersByTimeAsync(0);
    controller.abort();
    expect((await result).name).toBe('AbortError');
    await jest.advanceTimersByTimeAsync(2000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('bounds a failed quote burst to three requests', async () => {
    jest.useFakeTimers();
    for (let n = 0; n < 3; n++) respond({ error: 'UPSTREAM_ERROR' }, 503);
    const result = getSms4SatsApi()
      .getQuote('auto', 'lf')
      .catch(error => error);
    await jest.advanceTimersByTimeAsync(1500);
    expect(await result).toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(jest.getTimerCount()).toBe(0);
  });
  it.each([400, 403, 409])('does not retry a definitive HTTP %i quote rejection', async status => {
    respond({ error: status === 409 ? 'UNAVAILABLE' : 'HTTP_ERROR' }, status);
    await expect(getSms4SatsApi().getQuote('auto', 'lf')).rejects.toMatchObject({ status });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('distinguishes zero inventory in an HTTP 200 response from an HTTP failure', async () => {
    respond({ priceSats: 100, availability: 0, country: '6' });
    await expect(getSms4SatsApi().getQuote('auto', 'lf')).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('does not automatically repeat order creation on a server error', async () => {
    respond({ error: 'UPSTREAM_ERROR' }, 503);
    await expect(
      getSms4SatsApi().createOrder({ country: 'auto', service: 'lf' }, 'key'),
    ).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('rejects a plaintext access denial without retrying', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 403,
      headers: { get: (key: string) => (key === 'cf-ray' ? 'a4eba6a90bb2dede-SEA' : null) },
      text: async () => 'error code: 1010 private-token',
    });
    await expect(getSms4SatsApi().getQuote('auto', 'lf')).rejects.toMatchObject({ status: 403 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('returns long retry delays to the caller without blocking restoration or retrying early', async () => {
    jest.useFakeTimers();
    respond({ error: 'RATE_LIMITED' }, 429, '600');
    await expect(getSms4SatsApi().getQuote('auto', 'tg')).rejects.toMatchObject({
      retryAfterMs: 600000,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });
});
