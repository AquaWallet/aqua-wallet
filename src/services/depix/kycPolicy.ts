import { HttpError } from '../http/HttpClient';
import { isEulenError } from './eulenError';
import type { EulenKycSessionStatus } from './types';

const STOP_POLL_CODES = new Set([
  'EULEN_DEPOSIT_NOT_FOUND',
  'EULEN_KYC_SESSION_FORBIDDEN',
  'EULEN_KYC_SESSION_NOT_FOUND',
  'EULEN_KYC_DISABLED',
  'EULEN_KYC_PROVIDER_DISABLED',
]);

/** `null` means stop. Otherwise wait at least `fallbackMs`, or `Retry-After` when it is longer. */
export function pollRetryDelayMs(error: unknown, fallbackMs: number): number | null {
  if (error instanceof HttpError && error.status === 401) return null;
  if (isEulenError(error) && STOP_POLL_CODES.has(error.errorCode)) return null;
  const retryAfterSeconds = isEulenError(error)
    ? error.retryAfterSeconds
    : error instanceof HttpError
    ? error.retryAfterSeconds
    : undefined;
  const retryAfterMs = retryAfterSeconds === undefined ? fallbackMs : retryAfterSeconds * 1000;
  return Math.max(fallbackMs, retryAfterMs);
}

export const KYC_POLL_CREATED_MS = 20_000;
export const KYC_POLL_UNDER_REVIEW_MS = 60_000;
export const KYC_POLL_EXPIRED_PIX_MS = 5 * 60_000;

/** A late PIX can still move an expired pix session to `under_review` for a day after creation. */
export const KYC_PIX_EXPIRED_WINDOW_MS = 24 * 60 * 60 * 1000;

function ageMs(createdAtIso: string, nowMs: number): number | null {
  const created = Date.parse(createdAtIso);
  if (!Number.isFinite(created)) return null;
  return nowMs - created;
}

/** `null` means stop. The fast loop only runs while Noviuz has not decided. */
export function kycPollIntervalMs(
  status: EulenKycSessionStatus,
  createdAtIso: string,
  nowMs: number,
): number | null {
  if (status === 'created') return KYC_POLL_CREATED_MS;
  if (status === 'under_review') return KYC_POLL_UNDER_REVIEW_MS;
  if (status === 'expired') {
    const age = ageMs(createdAtIso, nowMs);
    if (age !== null && age < KYC_PIX_EXPIRED_WINDOW_MS) return KYC_POLL_EXPIRED_PIX_MS;
  }
  return null;
}

/** A second pix session can charge the user again, so an in-window `expired` does not allow one. */
export function canStartAnotherKycSession(
  status: EulenKycSessionStatus,
  createdAtIso: string,
  nowMs: number,
): boolean {
  if (status === 'rejected' || status === 'not_found' || status === 'cancelled') return true;
  if (status === 'expired') {
    const age = ageMs(createdAtIso, nowMs);
    return age !== null && age >= KYC_PIX_EXPIRED_WINDOW_MS;
  }
  return false;
}
