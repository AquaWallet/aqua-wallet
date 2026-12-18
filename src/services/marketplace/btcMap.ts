import type { ErrorLocalizationContext, LocalizableError } from '../errors/LocalizableError';
import { fetchOrThrowNetworkUnavailable } from '../errors/NetworkUnavailableError';
import { HttpTimeoutError } from '../http/HttpClient';

const BTC_MAP_API_URL = 'https://api.btcmap.org/v4';
const BTC_MAP_SEARCH_URL = `${BTC_MAP_API_URL}/search/`;
const REQUEST_TIMEOUT_MS = 15_000;
// The full merchant list is about 3 MB and BTC Map doesn't compress it
const ALL_PLACES_TIMEOUT_MS = 60_000;

const PLACE_DETAIL_FIELDS = [
  'id',
  'lat',
  'lon',
  'icon',
  'name',
  'address',
  'opening_hours',
  'comments',
  'verified_at',
  'osm_url',
  'phone',
  'website',
  'email',
  'twitter',
  'facebook',
  'instagram',
  'line',
  'telegram',
  'boosted_until',
  'required_app_url',
  'description',
  'payment_provider',
  'osm:payment:onchain',
  'osm:payment:lightning',
  'osm:payment:lightning_contactless',
].join(',');

export interface BtcMapPlace {
  id: number;
  lat: number;
  lon: number;
  name?: string;
  icon?: string;
  address?: string;
  opening_hours?: string;
  verified_at?: string;
  website?: string;
  phone?: string;
  email?: string;
  twitter?: string;
  facebook?: string;
  instagram?: string;
  line?: string;
  telegram?: string;
  osm_url?: string;
  /** Number of comments */
  comments?: number;
  boosted_until?: string;
  required_app_url?: string;
  description?: string;
  payment_provider?: string;
  'osm:payment:onchain'?: string;
  'osm:payment:lightning'?: string;
  'osm:payment:lightning_contactless'?: string;
}

export interface BtcMapEvent {
  id: number;
  lat: number;
  lon: number;
  name: string;
  website?: string;
  starts_at: string;
  ends_at?: string;
}

export interface BtcMapComment {
  id: number;
  text: string;
  created_at: string;
}

export interface BtcMapPlaceImage {
  id: number;
  url: string;
}

export interface BtcMapBoostQuote {
  quote_30d_sat: number;
  quote_90d_sat: number;
  quote_365d_sat: number;
}

export type BtcMapBoostDays = 30 | 90 | 365;

export class BtcMapError extends Error implements LocalizableError {
  constructor(message: string) {
    super(message);
    this.name = 'BtcMapError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('btcMapRequestFailed');
  }

  toLocalizedDetail(): string {
    return this.message;
  }
}

export function isBtcMapPlaceBoosted(place: BtcMapPlace, now = Date.now()): boolean {
  return !!place.boosted_until && Date.parse(place.boosted_until) > now;
}

/** The timeout also covers reading the body, and is cleared on every exit. */
export async function getJson<T>(
  url: string,
  signal?: AbortSignal,
  options: {
    timeoutMs?: number;
    headers?: Record<string, string>;
    body?: object;
    label?: string;
  } = {},
): Promise<T> {
  const { timeoutMs = REQUEST_TIMEOUT_MS, headers, body, label = 'BTC Map' } = options;
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort);
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    abort();
  }, timeoutMs);
  try {
    const response = await fetchOrThrowNetworkUnavailable(
      url,
      {
        signal: controller.signal,
        ...(body
          ? {
              method: 'POST',
              headers: { ...headers, 'Content-Type': 'application/json' },
              body: JSON.stringify(body),
            }
          : { headers }),
      },
      label,
    );
    if (!response.ok) throw new BtcMapError(`${label} request failed: ${response.status}`);
    try {
      return (await response.json()) as T;
    } catch {
      throw new BtcMapError(`${label} returned a body that is not JSON`);
    }
  } catch (error) {
    if (timedOut) throw new HttpTimeoutError(`${label} request timed out`);
    throw error;
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', abort);
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Returns a BOLT11 invoice that pays for the order once settled. */
async function postOrder(path: string, body: object, signal?: AbortSignal): Promise<string> {
  const data = await getJson<unknown>(`${BTC_MAP_API_URL}${path}`, signal, { body });
  const invoice = isObject(data) ? data.invoice : undefined;
  if (typeof invoice !== 'string' || !invoice) throw new BtcMapError('BTC Map returned no invoice');
  return invoice;
}

/** A BTC Map area (country, city or community) with its [west, south, east, north] bounds. */
export interface BtcMapArea {
  id: number;
  name: string;
  bbox: [number, number, number, number];
}

export interface BtcMapSearchResults {
  places: BtcMapPlace[];
  areas: BtcMapArea[];
  events: BtcMapEvent[];
}

function isEvent(value: unknown): value is BtcMapEvent {
  if (typeof value !== 'object' || value === null) return false;
  const event = value as Partial<BtcMapEvent>;
  return (
    typeof event.id === 'number' &&
    typeof event.name === 'string' &&
    typeof event.starts_at === 'string' &&
    typeof event.lat === 'number' &&
    Number.isFinite(event.lat) &&
    typeof event.lon === 'number' &&
    Number.isFinite(event.lon)
  );
}

function isArea(value: unknown): value is BtcMapArea {
  if (typeof value !== 'object' || value === null) return false;
  const area = value as Partial<BtcMapArea>;
  return (
    typeof area.id === 'number' &&
    typeof area.name === 'string' &&
    Array.isArray(area.bbox) &&
    area.bbox.length === 4 &&
    area.bbox.every(n => typeof n === 'number' && Number.isFinite(n))
  );
}

const isOptionalString = (value: unknown) => value == null || typeof value === 'string';

// Every text field the map or the place sheet reads; one of another type drops the place.
const PLACE_TEXT_FIELDS = [
  'name',
  'icon',
  'address',
  'opening_hours',
  'verified_at',
  'website',
  'phone',
  'email',
  'twitter',
  'facebook',
  'instagram',
  'line',
  'telegram',
  'osm_url',
  'boosted_until',
  'required_app_url',
  'description',
  'payment_provider',
  'osm:payment:onchain',
  'osm:payment:lightning',
  'osm:payment:lightning_contactless',
] as const satisfies readonly (keyof BtcMapPlace)[];

function isPlace(value: unknown): value is BtcMapPlace {
  if (typeof value !== 'object' || value === null) return false;
  const place = value as Partial<BtcMapPlace>;
  return (
    PLACE_TEXT_FIELDS.every(field => isOptionalString(place[field])) &&
    (place.comments == null || typeof place.comments === 'number') &&
    typeof place.id === 'number' &&
    Number.isInteger(place.id) &&
    typeof place.lat === 'number' &&
    Number.isFinite(place.lat) &&
    place.lat >= -90 &&
    place.lat <= 90 &&
    typeof place.lon === 'number' &&
    Number.isFinite(place.lon) &&
    place.lon >= -180 &&
    place.lon <= 180
  );
}

// What the map needs to draw and label every pin; the place sheet fetches the rest on tap
const MAP_PLACE_FIELDS = 'id,lat,lon,icon,name,address,boosted_until';

let allPlaces: Promise<BtcMapPlace[]> | null = null;

/**
 * Every active BTC Map merchant (about 30k, ~3 MB), fetched once per app session so the map
 * can cluster them at any zoom, the way BTC Map's own app does. A failed fetch isn't cached.
 */
export function fetchAllBtcMapPlaces(): Promise<BtcMapPlace[]> {
  allPlaces ??= (async () => {
    const data = await getJson<unknown>(
      `${BTC_MAP_API_URL}/places?fields=${MAP_PLACE_FIELDS}`,
      undefined,
      { timeoutMs: ALL_PLACES_TIMEOUT_MS },
    );
    if (!Array.isArray(data)) throw new BtcMapError('Invalid BTC Map response');
    return data.filter(isPlace);
  })().catch(error => {
    allPlaces = null;
    throw error;
  });
  return allPlaces;
}

/**
 * Merchants within `radiusKm` of a point: a small, quick first load so the map can show a
 * region while the full list downloads.
 */
export async function fetchBtcMapPlacesAround(
  lat: number,
  lon: number,
  radiusKm: number,
  signal?: AbortSignal,
): Promise<BtcMapPlace[]> {
  const data = await getJson<unknown>(
    `${BTC_MAP_API_URL}/places/search/?lat=${lat}&lon=${lon}&radius_km=${Math.round(radiusKm)}`,
    signal,
  );
  if (!Array.isArray(data)) throw new BtcMapError('Invalid BTC Map response');
  return data.filter(isPlace);
}

/** Test hook: forgets the session cache. */
export function resetBtcMapPlacesCache(): void {
  allPlaces = null;
}

/** Searches BTC Map merchants by name and areas (countries, cities, communities) by name. */
export async function searchBtcMap(
  query: string,
  signal?: AbortSignal,
): Promise<BtcMapSearchResults> {
  const data = await getJson<unknown>(
    `${BTC_MAP_SEARCH_URL}?q=${encodeURIComponent(query)}`,
    signal,
  );
  const results = (data as { results?: unknown })?.results;
  if (!Array.isArray(results)) throw new BtcMapError('Invalid BTC Map search response');

  const places: BtcMapPlace[] = [];
  const areas: BtcMapArea[] = [];
  const events: BtcMapEvent[] = [];
  for (const result of results) {
    const type = (result as { type?: unknown })?.type;
    if (type === 'place' && isPlace(result)) places.push(result);
    else if (type === 'area' && isArea(result)) {
      areas.push({ id: result.id, name: result.name, bbox: result.bbox });
    } else if (type === 'event' && isEvent(result)) events.push(result);
  }
  return { places, areas, events };
}

/** Fetches every field the place sheet shows; the nearby search omits payment methods. */
export async function fetchBtcMapPlace(id: number, signal?: AbortSignal): Promise<BtcMapPlace> {
  const place = await getJson<unknown>(
    `${BTC_MAP_API_URL}/places/${id}?fields=${PLACE_DETAIL_FIELDS}`,
    signal,
  );
  if (!isPlace(place)) throw new BtcMapError('Invalid BTC Map place');
  return place;
}

export async function fetchBtcMapPlaceComments(
  id: number,
  signal?: AbortSignal,
): Promise<BtcMapComment[]> {
  const data = await getJson<unknown>(`${BTC_MAP_API_URL}/places/${id}/comments`, signal);
  if (!Array.isArray(data)) return [];
  return data
    .filter(
      (c): c is BtcMapComment =>
        typeof c?.id === 'number' &&
        typeof c?.text === 'string' &&
        typeof c?.created_at === 'string',
    )
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

export async function fetchBtcMapPlaceImages(
  id: number,
  width: number,
  signal?: AbortSignal,
): Promise<BtcMapPlaceImage[]> {
  const data = await getJson<unknown>(`${BTC_MAP_API_URL}/places/${id}/images`, signal);
  if (!Array.isArray(data)) return [];
  return data
    .filter((image): image is { id: number } => typeof image?.id === 'number')
    .map(image => ({
      id: image.id,
      url: `${BTC_MAP_API_URL}/places/${id}/images/${image.id}?w=${Math.round(width)}`,
    }));
}

/** Upcoming live events worldwide; BTC Map lists a few dozen at a time. */
export async function fetchBtcMapEvents(signal?: AbortSignal): Promise<BtcMapEvent[]> {
  const data = await getJson<unknown>(`${BTC_MAP_API_URL}/events`, signal);
  return Array.isArray(data) ? data.filter(isEvent) : [];
}

function checkQuote(amount: unknown): number {
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0)
    throw new BtcMapError('BTC Map returned an invalid price');
  return amount;
}

export async function fetchBtcMapBoostQuote(signal?: AbortSignal): Promise<BtcMapBoostQuote> {
  const quote = await getJson<unknown>(`${BTC_MAP_API_URL}/place-boosts/quote`, signal);
  if (!isObject(quote)) throw new BtcMapError('BTC Map returned an invalid price');
  return {
    quote_30d_sat: checkQuote(quote.quote_30d_sat),
    quote_90d_sat: checkQuote(quote.quote_90d_sat),
    quote_365d_sat: checkQuote(quote.quote_365d_sat),
  };
}

export function orderBtcMapBoost(
  placeId: number,
  days: BtcMapBoostDays,
  signal?: AbortSignal,
): Promise<string> {
  return postOrder('/place-boosts', { place_id: String(placeId), days }, signal);
}
