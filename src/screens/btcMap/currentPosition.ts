import { PermissionsAndroid, Platform } from 'react-native';
import { LocationManager, type GeolocationPosition } from '@maplibre/maplibre-react-native';

const FIRST_FIX_TIMEOUT_MS = 10_000;

/**
 * MapLibre's own request wants both Android permissions, so someone who picks
 * "Approximate" (coarse only, Android 12+) would be refused; coarse is enough
 * to centre the map.
 */
export async function requestLocationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return LocationManager.requestPermissions();
  const { ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION } = PermissionsAndroid.PERMISSIONS;
  const result = await PermissionsAndroid.requestMultiple([
    ACCESS_FINE_LOCATION,
    ACCESS_COARSE_LOCATION,
  ]);
  return result[ACCESS_COARSE_LOCATION] === PermissionsAndroid.RESULTS.GRANTED;
}

export async function fetchCurrentPosition(
  signal: AbortSignal,
): Promise<GeolocationPosition | undefined> {
  const cached = await LocationManager.getCurrentPosition();
  if (cached || signal.aborted) return cached;

  return new Promise(resolve => {
    const finish = (position?: GeolocationPosition) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      LocationManager.removeListener(finish);
      resolve(position);
    };
    const onAbort = () => finish();
    const timer = setTimeout(finish, FIRST_FIX_TIMEOUT_MS);
    signal.addEventListener('abort', onAbort);
    LocationManager.addListener(finish);
  });
}
