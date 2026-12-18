import {
  buildPlaceIndex,
  normalizePlaceName,
  searchPlaceNames,
} from '../../src/screens/btcMap/placeSearch';
import { COUNTRY_BOUNDS } from '../../src/screens/btcMap/countryBounds';

describe('searchPlaceNames on the bundled data', () => {
  it('finds a big city and names its country', () => {
    const [first] = searchPlaceNames('bangkok', 'en');
    expect(first).toMatchObject({ name: 'Bangkok', detail: 'Thailand' });
    const [west, south, east, north] = first.bbox;
    expect(west).toBeLessThan(100.5);
    expect(east).toBeGreaterThan(100.5);
    expect(south).toBeLessThan(13.75);
    expect(north).toBeGreaterThan(13.75);
  });

  it('shows names in the app language', () => {
    expect(searchPlaceNames('bangkok', 'th')[0]).toMatchObject({
      name: 'กรุงเทพมหานคร',
      detail: 'ไทย',
    });
  });

  it('finds a small town by its native-script name', () => {
    expect(searchPlaceNames('หาดใหญ่', 'en')[0]).toMatchObject({ name: 'หาดใหญ่' });
  });

  it('puts the country first and uses its bounds', () => {
    const [first] = searchPlaceNames('thailand', 'en');
    expect(first).toMatchObject({ key: 'country-TH', name: 'Thailand', detail: undefined });
    expect(first.bbox).toEqual(COUNTRY_BOUNDS.TH);
  });

  it('ignores case and accents', () => {
    expect(searchPlaceNames('SAO PAULO', 'en')[0]).toMatchObject({ name: 'São Paulo' });
  });

  it('puts a whole-name match ahead of bigger places that only start with it', () => {
    expect(searchPlaceNames('san', 'en')[0]).toMatchObject({ name: 'San', detail: 'Mali' });
  });

  it('ranks bigger places first among prefix matches and respects the limit', () => {
    const results = searchPlaceNames('sant', 'en', 3);
    expect(results.map(r => r.name)).toEqual([
      'Santiago',
      'Santo Domingo',
      'Santa Cruz de la Sierra',
    ]);
  });

  it('returns nothing for a blank or unknown query', () => {
    expect(searchPlaceNames('   ', 'en')).toEqual([]);
    expect(searchPlaceNames('qqqzzzxx', 'en')).toEqual([]);
  });
});

describe('buildPlaceIndex', () => {
  it('skips malformed rows and countries without bounds', () => {
    const index = buildPlaceIndex({
      countries: ['TH|Thailand|th=ไทย', 'ZZ|Nowhere|'],
      cities: ['Bangkok|100.5|13.75|TH|5104|', 'Broken|x|13|TH|1|', '|1|2|TH|3|'],
    });
    expect(index.countries.map(c => c.key)).toEqual(['country-TH']);
    expect(index.cities.map(c => c.name)).toEqual(['Bangkok']);
  });
});

it('normalizes case and Latin accents but keeps other scripts intact', () => {
  expect(normalizePlaceName(' Zürich ')).toBe('zurich');
  expect(normalizePlaceName('เชียงใหม่')).toBe('เชียงใหม่'.normalize('NFD'));
});
