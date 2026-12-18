import { clusterBounds } from '../../src/screens/btcMap/clusterBounds';

const point = (lon: number, lat: number): GeoJSON.Feature => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: {},
});

it('bounds every point', () => {
  expect(clusterBounds([point(100.5, 13.7), point(100.6, 13.8), point(100.4, 13.75)])).toEqual([
    100.4, 13.7, 100.6, 13.8,
  ]);
});

it('returns null when the points are too close together to fit', () => {
  expect(clusterBounds([point(100.5, 13.7), point(100.5001, 13.7001)])).toBeNull();
});

it('returns null without points', () => {
  expect(clusterBounds([])).toBeNull();
});
