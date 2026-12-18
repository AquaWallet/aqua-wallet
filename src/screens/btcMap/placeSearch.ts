import { COUNTRY_BOUNDS } from './countryBounds';

/** A country or city to move the map to. */
export interface NamedPlace {
  key: string;
  name: string;
  /** The country a city is in. */
  detail?: string;
  /** West, south, east, north, as `Camera.fitBounds` takes it. */
  bbox: [number, number, number, number];
}

interface PlaceNamesData {
  /** `code|name|lang=name;...` */
  countries: string[];
  /** `name|lon|lat|country|thousands of people|lang=name;...`, biggest first. */
  cities: string[];
}

interface Entry {
  key: string;
  name: string;
  localized: Record<string, string>;
  /** Every name, normalized for matching, with the name it came from. */
  searchNames: [string, string][];
  country: string;
  population: number;
  bbox: [number, number, number, number];
}

interface Index {
  countries: Entry[];
  cities: Entry[];
  countryByCode: Record<string, Entry>;
}

const KM_PER_DEGREE = 111;

let index: Index | null = null;

const COMBINING_MARKS = /[̀-ͯ]/g;

/** Case- and accent-insensitive, so "sao paulo" finds "São Paulo". Leaves other scripts' marks alone. */
export function normalizePlaceName(value: string): string {
  let text = value.trim().toLowerCase();
  try {
    text = text.normalize('NFD').replace(COMBINING_MARKS, '');
  } catch {
    // An engine without normalize() still matches exact accents.
  }
  return text;
}

function parseLocalized(field: string | undefined): Record<string, string> {
  const localized: Record<string, string> = {};
  for (const pair of field ? field.split(';') : []) {
    const at = pair.indexOf('=');
    if (at > 0) localized[pair.slice(0, at)] = pair.slice(at + 1);
  }
  return localized;
}

function searchNames(name: string, localized: Record<string, string>): [string, string][] {
  const names = [name, ...Object.values(localized)];
  return [...new Set(names)].map(original => [normalizePlaceName(original), original]);
}

/** A box around a city that grows with its population, so a capital fits with its suburbs. */
function cityBox(lon: number, lat: number, thousands: number): Entry['bbox'] {
  const radiusKm = Math.min(Math.max(3 + Math.sqrt(thousands) * 0.4, 4), 40);
  const dLat = radiusKm / KM_PER_DEGREE;
  const dLon = radiusKm / (KM_PER_DEGREE * Math.max(Math.cos((lat * Math.PI) / 180), 0.1));
  return [lon - dLon, lat - dLat, lon + dLon, lat + dLat];
}

export function buildPlaceIndex(data: PlaceNamesData): Index {
  const countries: Entry[] = [];
  const countryByCode: Record<string, Entry> = {};
  for (const row of data.countries) {
    const [code, name, names] = row.split('|');
    const bbox = COUNTRY_BOUNDS[code];
    if (!bbox || !name) continue;
    const localized = parseLocalized(names);
    const entry: Entry = {
      key: `country-${code}`,
      name,
      localized,
      searchNames: searchNames(name, localized),
      country: code,
      population: Infinity,
      bbox,
    };
    countries.push(entry);
    countryByCode[code] = entry;
  }

  const cities: Entry[] = [];
  data.cities.forEach((row, i) => {
    const [name, lonText, latText, country, thousands, names] = row.split('|');
    const lon = Number(lonText);
    const lat = Number(latText);
    const population = Number(thousands);
    if (!name || !Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(population)) {
      return;
    }
    const localized = parseLocalized(names);
    cities.push({
      key: `city-${i}`,
      name,
      localized,
      searchNames: searchNames(name, localized),
      country,
      population,
      bbox: cityBox(lon, lat, population),
    });
  });

  return { countries, cities, countryByCode };
}

/**
 * Parses the bundled GeoNames data. It is a large module, so the map calls this once it has
 * opened rather than paying for it at app start; a search before then loads it on the spot.
 */
export function loadPlaceNames(): Index {
  if (!index) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    index = buildPlaceIndex(require('./placeNames.json') as PlaceNamesData);
  }
  return index;
}

/** 0 for the whole name, 1 for its start, 2 for the start of a later word, null for no match. */
function matchTier(name: string, query: string): number | null {
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  for (let at = name.indexOf(query); at > 0; at = name.indexOf(query, at + 1)) {
    if (/[\s\-'’(]/.test(name[at - 1])) return 2;
  }
  return null;
}

interface Match {
  /** Matched through a name in neither the app language nor the GeoNames default. */
  foreign: boolean;
  tier: number;
  matched: string;
}

/** Negative when `a` is the better match. */
function compareMatches(a: Match, b: Match): number {
  return Number(a.foreign) - Number(b.foreign) || a.tier - b.tier;
}

function bestMatch(entry: Entry, query: string, lang: string): Match | null {
  let best: Match | null = null;
  for (const [normalized, original] of entry.searchNames) {
    const tier = matchTier(normalized, query);
    if (tier === null) continue;
    const foreign = original !== entry.name && original !== entry.localized[lang];
    const match = { foreign, tier, matched: original };
    if (!best || compareMatches(match, best) < 0) best = match;
  }
  return best;
}

/**
 * Countries and cities whose name, in any language the data has, starts with `query`.
 * Matches on the app-language or default name come first, so "Sant" finds Santiago before
 * Saint Lucia's Spanish name. Names are shown in `language` when the data has it, otherwise
 * in the language the user typed (a Thai-script search shows the Thai name).
 */
export function searchPlaceNames(query: string, language: string, limit = 5): NamedPlace[] {
  const normalizedQuery = normalizePlaceName(query);
  if (!normalizedQuery) return [];
  const { countries, cities, countryByCode } = loadPlaceNames();
  const lang = language.split('-')[0];

  const hits: (Match & { entry: Entry })[] = [];
  for (const entry of [...countries, ...cities]) {
    const match = bestMatch(entry, normalizedQuery, lang);
    if (match) hits.push({ entry, ...match });
  }
  hits.sort((a, b) => compareMatches(a, b) || b.entry.population - a.entry.population);

  return hits.slice(0, limit).map(({ entry, matched }) => {
    const country = entry.key.startsWith('city-') ? countryByCode[entry.country] : undefined;
    return {
      key: entry.key,
      name: entry.localized[lang] ?? matched,
      detail: country ? country.localized[lang] ?? country.name : undefined,
      bbox: entry.bbox,
    };
  });
}
