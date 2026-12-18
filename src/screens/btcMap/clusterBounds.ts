import type { LngLatBounds } from '@maplibre/maplibre-react-native';

// Below this span (about 200 m) fitting the bounds would zoom in absurdly far
const MIN_SPAN_DEGREES = 0.002;

/** [west, south, east, north] around the points, or null when they're too close together to fit. */
export function clusterBounds(points: GeoJSON.Feature[]): LngLatBounds | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const { geometry } of points) {
    if (geometry?.type !== 'Point') continue;
    const [lon, lat] = geometry.coordinates;
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  if (west === Infinity) return null;
  if (east - west < MIN_SPAN_DEGREES && north - south < MIN_SPAN_DEGREES) return null;
  return [west, south, east, north];
}
