import { HttpError, HttpTimeoutError } from '../../src/services/http/HttpClient';
import {
  EulenApiError,
  isAmbiguousDepositCreateFailure,
  isMissingEulenProfile,
  toEulenError,
} from '../../src/services/depix/eulenError';

const ctx = { t: ((key: string) => key) as never, formatCrypto: () => '' };

describe('Eulen API errors', () => {
  it('maps a business error and keeps a DRF 401 as an HttpError', () => {
    const mapped = toEulenError(
      new HttpError(
        400,
        'blocked',
        {
          error_code: 'EULEN_DEPOSIT_NOT_ALLOWED_BY_USER_INFO',
          message: 'no',
          details: { reason: 'daily_limit' },
        },
        12,
      ),
    );
    expect(mapped).toBeInstanceOf(EulenApiError);
    const error = mapped as EulenApiError;
    expect(error.retryAfterSeconds).toBe(12);
    expect(error.toLocalizedMessage(ctx)).toBe('depixErrorDailyLimit');
    expect(error.toLocalizedDetail()).toBe('no');

    const unauthorized = toEulenError(
      new HttpError(401, 'Authentication credentials were not provided.', {
        detail: 'Authentication credentials were not provided.',
      }),
    );
    expect(unauthorized).toBeInstanceOf(HttpError);
    expect(unauthorized).not.toBeInstanceOf(EulenApiError);
  });

  it('uses the blocked copy when the daily limit is not the reason', () => {
    const error = new EulenApiError({
      status: 400,
      errorCode: 'EULEN_DEPOSIT_NOT_ALLOWED_BY_USER_INFO',
      message: 'blocked',
      details: { reason: 'blocked' },
    });
    expect(error.toLocalizedMessage(ctx)).toBe('depixDepositBlocked');
  });

  it('treats a missing profile as empty-account, not a transport failure', () => {
    const missing = new EulenApiError({
      status: 404,
      errorCode: 'EULEN_PROFILE_NOT_FOUND',
      message: 'missing',
    });
    const down = new EulenApiError({
      status: 502,
      errorCode: 'EULEN_USER_INFO_API_ERROR',
      message: 'down',
    });
    expect(isMissingEulenProfile(missing)).toBe(true);
    expect(isMissingEulenProfile(down)).toBe(false);
    expect(down.toLocalizedMessage(ctx)).toBe('depixErrorUserInfo');
  });

  it('does not treat an explicit API rejection as an ambiguous create', () => {
    expect(isAmbiguousDepositCreateFailure(new HttpTimeoutError('timeout'))).toBe(true);
    expect(isAmbiguousDepositCreateFailure(new TypeError('Network request failed'))).toBe(true);
    expect(
      isAmbiguousDepositCreateFailure(
        new EulenApiError({
          status: 502,
          errorCode: 'EULEN_DEPOSIT_API_ERROR',
          message: 'rejected',
        }),
      ),
    ).toBe(false);
    expect(isAmbiguousDepositCreateFailure(new HttpError(500, 'nope'))).toBe(true);
    expect(isAmbiguousDepositCreateFailure(new HttpError(400, 'nope'))).toBe(false);
  });
});
