import { Linking } from 'react-native';
import { logger, urlOriginForLog } from '../../utils/logger';

const LOG_TAG = 'BtcMapLink';

// BTC Map links come from crowd-edited OSM data. Anything outside these schemes
// (lightning:, bitcoin:, aqua:, intent:, ...) could deep link into a payment flow.
const SAFE_SCHEMES = ['http', 'https', 'mailto', 'tel', 'geo'];

/** Returns the URL if its scheme is safe to open, adding https:// when it has none; otherwise null. */
export function safeUrl(url: string | null | undefined): string | null {
  const trimmed = url?.trim();
  if (!trimmed) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed)?.[1];
  // "example.com:8080" parses as a scheme, so only treat it as one when no dot precedes it
  if (!scheme || scheme.includes('.')) return `https://${trimmed}`;
  return SAFE_SCHEMES.includes(scheme.toLowerCase()) ? trimmed : null;
}

export function openUrl(url: string): void {
  const safe = safeUrl(url);
  if (!safe) {
    logger.warn(LOG_TAG, 'Blocked link with unsafe scheme');
    return;
  }
  Linking.openURL(safe).catch(() =>
    logger.warn(LOG_TAG, `Failed to open: ${urlOriginForLog(safe)}`),
  );
}
