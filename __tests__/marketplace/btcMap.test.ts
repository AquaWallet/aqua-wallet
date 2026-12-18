import {
  fetchBtcMapBoostQuote,
  fetchBtcMapEvents,
  fetchBtcMapPlaceComments,
  fetchAllBtcMapPlaces,
  fetchBtcMapPlacesAround,
  isBtcMapPlaceBoosted,
  orderBtcMapBoost,
  resetBtcMapPlacesCache,
  searchBtcMap,
} from '../../src/services/marketplace/btcMap';
import { HttpTimeoutError } from '../../src/services/http/HttpClient';

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  resetBtcMapPlacesCache();
});

it('fetches every place once with only the map fields and drops invalid coordinates', async () => {
  const fetchMock = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => [
      { id: 1, lat: 13.75, lon: 100.5, name: 'Coffee' },
      { id: 2, lat: 999, lon: 100.5 },
    ],
  });
  global.fetch = fetchMock as unknown as typeof fetch;

  await expect(fetchAllBtcMapPlaces()).resolves.toEqual([
    { id: 1, lat: 13.75, lon: 100.5, name: 'Coffee' },
  ]);
  await fetchAllBtcMapPlaces();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith(
    'https://api.btcmap.org/v4/places?fields=id,lat,lon,icon,name,address,boosted_until',
    { signal: expect.anything() },
  );
});

it('retries after a failed fetch instead of caching the failure', async () => {
  const fetchMock = jest
    .fn()
    .mockResolvedValueOnce({ ok: false, status: 503 })
    .mockResolvedValueOnce({ ok: true, json: async () => [{ id: 1, lat: 1, lon: 2 }] });
  global.fetch = fetchMock as unknown as typeof fetch;

  await expect(fetchAllBtcMapPlaces()).rejects.toThrow('503');
  await expect(fetchAllBtcMapPlaces()).resolves.toEqual([{ id: 1, lat: 1, lon: 2 }]);
});

it('fetches the places around a point and drops invalid ones', async () => {
  const fetchMock = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => [{ id: 1, lat: 13.75, lon: 100.5 }, { id: 2 }],
  });
  global.fetch = fetchMock as unknown as typeof fetch;

  await expect(fetchBtcMapPlacesAround(13.75, 100.5, 812.4)).resolves.toEqual([
    { id: 1, lat: 13.75, lon: 100.5 },
  ]);
  expect(fetchMock.mock.calls[0][0]).toBe(
    'https://api.btcmap.org/v4/places/search/?lat=13.75&lon=100.5&radius_km=812',
  );
});

function mockFetch(body: unknown, ok = true) {
  const fetchMock = jest
    .fn()
    .mockResolvedValue({ ok, status: ok ? 200 : 500, json: async () => body });
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

it('splits combined search results into places, areas and events, dropping malformed ones', async () => {
  const fetchMock = mockFetch({
    results: [
      { type: 'place', id: 1, lat: 13.7, lon: 100.5, name: 'Cafe' },
      { type: 'place', id: 2, lat: 13.7 },
      { type: 'area', id: 610, name: 'Thailand', alias: 'th', bbox: [97.3, 5.6, 105.6, 20.4] },
      { type: 'area', id: 611, name: 'No bounds' },
      {
        type: 'event',
        id: 147,
        lat: -34.5,
        lon: -58.3,
        name: 'LABITCONF',
        starts_at: '2026-10-30T09:00:00-03:00',
      },
      { type: 'user', id: 9 },
    ],
  });

  await expect(searchBtcMap('thai land')).resolves.toEqual({
    places: [{ type: 'place', id: 1, lat: 13.7, lon: 100.5, name: 'Cafe' }],
    areas: [{ id: 610, name: 'Thailand', bbox: [97.3, 5.6, 105.6, 20.4] }],
    events: [
      {
        type: 'event',
        id: 147,
        lat: -34.5,
        lon: -58.3,
        name: 'LABITCONF',
        starts_at: '2026-10-30T09:00:00-03:00',
      },
    ],
  });
  expect(fetchMock).toHaveBeenCalledWith('https://api.btcmap.org/v4/search/?q=thai%20land', {
    signal: expect.anything(),
  });
});

it('rejects a search response without a results array', async () => {
  mockFetch({ error: 'nope' });
  await expect(searchBtcMap('cafe')).rejects.toThrow('Invalid BTC Map search response');
});

it('returns comments newest first', async () => {
  mockFetch([
    { id: 1, text: 'old', created_at: '2025-01-01T00:00:00Z' },
    { id: 2, text: 'new', created_at: '2026-01-01T00:00:00Z' },
    { id: 3 },
  ]);
  const comments = await fetchBtcMapPlaceComments(5);
  expect(comments.map(c => c.id)).toEqual([2, 1]);
});

it('treats only a future boosted_until as boosted', () => {
  const now = Date.parse('2026-10-29T00:00:00Z');
  const place = { id: 1, lat: 0, lon: 0 };
  expect(isBtcMapPlaceBoosted({ ...place, boosted_until: '2026-11-01T00:00:00Z' }, now)).toBe(true);
  expect(isBtcMapPlaceBoosted({ ...place, boosted_until: '2026-10-01T00:00:00Z' }, now)).toBe(
    false,
  );
  expect(isBtcMapPlaceBoosted(place, now)).toBe(false);
});

it('orders a boost and returns its Lightning invoice', async () => {
  const fetchMock = mockFetch({ invoice_id: 'abc', invoice: 'lnbc1test' });
  await expect(orderBtcMapBoost(42, 90)).resolves.toBe('lnbc1test');
  expect(fetchMock).toHaveBeenCalledWith('https://api.btcmap.org/v4/place-boosts', {
    signal: expect.any(AbortSignal),
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ place_id: '42', days: 90 }),
  });
});

it('fails an order when BTC Map returns no invoice', async () => {
  mockFetch({ invoice_id: 'abc' });
  await expect(orderBtcMapBoost(42, 30)).rejects.toThrow('BTC Map returned no invoice');
});

it('fails an order cleanly when BTC Map answers null', async () => {
  mockFetch(null);
  await expect(orderBtcMapBoost(42, 30)).rejects.toThrow('BTC Map returned no invoice');
});

describe('request lifetime', () => {
  const hangUntilAborted = () => {
    global.fetch = jest.fn(
      (_url: unknown, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    ) as unknown as typeof fetch;
  };

  afterEach(() => {
    jest.useRealTimers();
  });

  it('gives up on a stalled request', async () => {
    jest.useFakeTimers();
    hangUntilAborted();
    const request = fetchBtcMapEvents();
    jest.advanceTimersByTime(15_000);
    await expect(request).rejects.toThrow(HttpTimeoutError);
  });

  it('still honours the caller aborting', async () => {
    hangUntilAborted();
    const controller = new AbortController();
    const request = fetchBtcMapEvents(controller.signal);
    controller.abort();
    await expect(request).rejects.toThrow('aborted');
  });

  it('gives up on a stalled order', async () => {
    jest.useFakeTimers();
    hangUntilAborted();
    const request = orderBtcMapBoost(42, 30);
    jest.advanceTimersByTime(15_000);
    await expect(request).rejects.toThrow(HttpTimeoutError);
  });

  it('cancels an order when the caller aborts', async () => {
    hangUntilAborted();
    const controller = new AbortController();
    const request = orderBtcMapBoost(42, 30, controller.signal);
    controller.abort();
    await expect(request).rejects.toThrow('aborted');
  });
});

it('drops places with a text field that is not a string', async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => [
      { id: 1, lat: 1, lon: 2, name: 7 },
      { id: 2, lat: 1, lon: 2, address: {} },
      { id: 3, lat: 1, lon: 2, name: null, address: '' },
      { id: 4, lat: 1, lon: 2, phone: 5551234 },
    ],
  }) as unknown as typeof fetch;
  resetBtcMapPlacesCache();
  await expect(fetchAllBtcMapPlaces()).resolves.toEqual([
    { id: 3, lat: 1, lon: 2, name: null, address: '' },
  ]);
});

it('returns valid prices', async () => {
  mockFetch({ quote_30d_sat: 5000, quote_90d_sat: 10000, quote_365d_sat: 30000 });
  await expect(fetchBtcMapBoostQuote()).resolves.toEqual({
    quote_30d_sat: 5000,
    quote_90d_sat: 10000,
    quote_365d_sat: 30000,
  });
});

it('rejects prices that are missing, not whole sats or not positive', async () => {
  for (const quote of [undefined, '500', 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    mockFetch({ quote_30d_sat: quote, quote_90d_sat: 10000, quote_365d_sat: 30000 });
    await expect(fetchBtcMapBoostQuote()).rejects.toThrow('BTC Map returned an invalid price');
  }
  mockFetch({ quote_30d_sat: 5000, quote_90d_sat: null, quote_365d_sat: 30000 });
  await expect(fetchBtcMapBoostQuote()).rejects.toThrow('BTC Map returned an invalid price');
  mockFetch(null);
  await expect(fetchBtcMapBoostQuote()).rejects.toThrow('BTC Map returned an invalid price');
});
