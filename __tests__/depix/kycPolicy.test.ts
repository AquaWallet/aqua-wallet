import { HttpError } from '../../src/services/http/HttpClient';
import { EulenApiError } from '../../src/services/depix/eulenError';
import {
  KYC_PIX_EXPIRED_WINDOW_MS,
  KYC_POLL_CREATED_MS,
  KYC_POLL_EXPIRED_PIX_MS,
  KYC_POLL_UNDER_REVIEW_MS,
  canStartAnotherKycSession,
  kycPollIntervalMs,
  pollRetryDelayMs,
} from '../../src/services/depix/kycPolicy';

const CREATED_AT = '2026-11-19T14:00:00.000Z';
const createdMs = Date.parse(CREATED_AT);

describe('pix KYC polling', () => {
  it('polls quickly only while Noviuz has not decided', () => {
    expect(kycPollIntervalMs('created', CREATED_AT, createdMs)).toBe(KYC_POLL_CREATED_MS);
    expect(kycPollIntervalMs('under_review', CREATED_AT, createdMs)).toBe(KYC_POLL_UNDER_REVIEW_MS);
    expect(kycPollIntervalMs('approved', CREATED_AT, createdMs)).toBeNull();
    expect(kycPollIntervalMs('rejected', CREATED_AT, createdMs)).toBeNull();
    expect(kycPollIntervalMs('identity_conflict', CREATED_AT, createdMs)).toBeNull();
  });

  it('keeps an expired pix session open for 24 hours and then lets the user start another', () => {
    const inside = createdMs + KYC_PIX_EXPIRED_WINDOW_MS - 1;
    const outside = createdMs + KYC_PIX_EXPIRED_WINDOW_MS;

    expect(kycPollIntervalMs('expired', CREATED_AT, inside)).toBe(KYC_POLL_EXPIRED_PIX_MS);
    expect(canStartAnotherKycSession('expired', CREATED_AT, inside)).toBe(false);

    expect(kycPollIntervalMs('expired', CREATED_AT, outside)).toBeNull();
    expect(canStartAnotherKycSession('expired', CREATED_AT, outside)).toBe(true);
    expect(canStartAnotherKycSession('rejected', CREATED_AT, inside)).toBe(true);
    expect(canStartAnotherKycSession('created', CREATED_AT, outside)).toBe(false);
  });

  it('stops on errors that will not change and waits for Retry-After otherwise', () => {
    expect(pollRetryDelayMs(new HttpError(401, 'Not authenticated'), 10_000)).toBeNull();
    expect(
      pollRetryDelayMs(
        new EulenApiError({
          status: 404,
          errorCode: 'EULEN_DEPOSIT_NOT_FOUND',
          message: 'gone',
        }),
        10_000,
      ),
    ).toBeNull();
    expect(
      pollRetryDelayMs(
        new EulenApiError({
          status: 403,
          errorCode: 'EULEN_KYC_SESSION_FORBIDDEN',
          message: 'no',
        }),
        20_000,
      ),
    ).toBeNull();
    expect(pollRetryDelayMs(new HttpError(503, 'down'), 10_000)).toBe(10_000);
    expect(pollRetryDelayMs(new HttpError(429, 'slow', undefined, 30), 10_000)).toBe(30_000);
    expect(
      pollRetryDelayMs(
        new EulenApiError({
          status: 429,
          errorCode: 'NOVIUZ_RATE_LIMITED',
          message: 'slow',
          retryAfterSeconds: 30,
        }),
        10_000,
      ),
    ).toBe(30_000);
  });
});
