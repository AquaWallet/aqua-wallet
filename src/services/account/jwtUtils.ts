import { logger } from '../../utils/logger';

const LOG_TAG = 'JwtUtils';

const DEFAULT_EXPIRY_THRESHOLD_MS = 60 * 60 * 1000;

/**
 * Decode the payload (middle segment) of a JWT token.
 * Returns null if the token is malformed or cannot be decoded.
 */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) {
      return null;
    }

    // Base64url → Base64 → decode
    let base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    // Pad to multiple of 4
    while (base64.length % 4 !== 0) {
      base64 += '=';
    }

    const decoded = atob(base64);
    return JSON.parse(decoded);
  } catch (e) {
    logger.warn(LOG_TAG, 'Failed to decode JWT payload', e);
    return null;
  }
}

/**
 * Get the expiration date of a JWT token.
 * Returns null if token is malformed or has no exp claim.
 */
export function getTokenExpiration(token: string): Date | null {
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload.exp !== 'number') {
    return null;
  }
  return new Date(payload.exp * 1000);
}

/**
 * Get remaining milliseconds until token expires.
 * Returns null if token is malformed or has no exp claim.
 */
export function getTokenRemainingMs(token: string): number | null {
  const expiration = getTokenExpiration(token);
  if (!expiration) {
    return null;
  }
  return expiration.getTime() - Date.now();
}

/**
 * Check if a JWT token is expired or about to expire.
 * Treats decode failures as expired (forces refresh).
 *
 * @param thresholdMs - Defaults to 1 hour.
 */
export function isTokenExpiredOrAboutToExpire(
  token: string,
  thresholdMs: number = DEFAULT_EXPIRY_THRESHOLD_MS,
): boolean {
  const remaining = getTokenRemainingMs(token);
  if (remaining === null) {
    logger.warn(LOG_TAG, 'Cannot determine token expiry, treating as expired');
    return true;
  }
  return remaining <= thresholdMs;
}
