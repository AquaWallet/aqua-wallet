import { HttpError, HttpTimeoutError, isRecord } from '../http/HttpClient';
import type { LocalizableError, ErrorLocalizationContext } from '../errors/LocalizableError';

const PROFILE_MISSING_CODES = new Set(['EULEN_PROFILE_NOT_FOUND', 'EULEN_PROFILE_REQUIRED']);

export class EulenApiError extends Error implements LocalizableError {
  readonly status: number;
  readonly errorCode: string;
  readonly details: Record<string, unknown>;
  readonly retryAfterSeconds?: number;

  constructor(options: {
    status: number;
    errorCode: string;
    message: string;
    details?: Record<string, unknown>;
    retryAfterSeconds?: number;
  }) {
    super(options.message);
    this.name = 'EulenApiError';
    this.status = options.status;
    this.errorCode = options.errorCode;
    this.details = options.details ?? {};
    this.retryAfterSeconds = options.retryAfterSeconds;
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    if (this.errorCode === 'EULEN_DEPOSIT_NOT_ALLOWED_BY_USER_INFO') {
      return this.details.reason === 'daily_limit'
        ? t('depixErrorDailyLimit')
        : t('depixDepositBlocked');
    }
    switch (this.errorCode) {
      case 'EULEN_PROFILE_REQUIRED':
      case 'EULEN_PROFILE_NOT_FOUND':
        return t('depixErrorProfileRequired');
      case 'EULEN_KYC_DISABLED':
        return t('depixErrorKycDisabled');
      case 'EULEN_KYC_PROVIDER_DISABLED':
        return t('depixErrorKycProviderDisabled');
      case 'EULEN_KYC_ALREADY_VERIFIED':
        return t('depixErrorAlreadyVerified');
      case 'EULEN_KYC_MISSING_EUID':
        return t('depixErrorMissingEuid');
      case 'EULEN_KYC_SESSION_FORBIDDEN':
        return t('depixErrorSessionForbidden');
      case 'EULEN_KYC_SESSION_NOT_FOUND':
        return t('depixErrorSessionNotFound');
      case 'EULEN_KYC_EUID_ALREADY_BOUND':
        return t('depixKycIdentityConflict');
      case 'EULEN_KYC_EUID_MISMATCH':
        return t('depixErrorEuidMismatch');
      case 'EULEN_AMOUNT_TOO_SMALL':
        return t('depixErrorAmountTooSmall');
      case 'EULEN_DEPOSIT_API_ERROR':
        return t('depixErrorDepositApi');
      case 'EULEN_DEPOSIT_NOT_FOUND':
        return t('depixErrorDepositNotFound');
      case 'EULEN_DEPOSIT_STATUS_API_ERROR':
      case 'EULEN_RESPONSE_SCHEMA_MISMATCH':
        return t('depixErrorStatusUnavailable');
      case 'EULEN_USER_INFO_API_ERROR':
        return t('depixErrorUserInfo');
      case 'EULEN_KYC_MINT_API_ERROR':
      case 'NOVIUZ_API_ERROR':
        return t('depixErrorKycUnavailable');
      case 'NOVIUZ_RATE_LIMITED':
        return t('depixErrorRateLimited');
      case 'VALIDATION_ERROR':
        return t('depixErrorValidation');
      default:
        return t('somethingWentWrong');
    }
  }

  toLocalizedDetail(): string | undefined {
    return this.message || undefined;
  }
}

export function isEulenError(error: unknown, code?: string): error is EulenApiError {
  return error instanceof EulenApiError && (code === undefined || error.errorCode === code);
}

export function isMissingEulenProfile(error: unknown): boolean {
  return isEulenError(error) && error.status === 404 && PROFILE_MISSING_CODES.has(error.errorCode);
}

/**
 * A create call that may have reached Ankara. A typed API error means no deposit was stored.
 * A timeout, a dropped connection, or an HTTP 5xx without `error_code` cannot say that.
 */
export function isAmbiguousDepositCreateFailure(error: unknown): boolean {
  if (error instanceof HttpTimeoutError) return true;
  if (error instanceof EulenApiError) return false;
  if (error instanceof HttpError) return error.status >= 500;
  return true;
}

/** Business errors use `error_code`. A DRF 401 (`detail` only) stays an `HttpError`. */
export function toEulenError(error: unknown): unknown {
  if (!(error instanceof HttpError)) return error;
  const body = error.body;
  if (!isRecord(body) || typeof body.error_code !== 'string') return error;
  const details = isRecord(body.details) ? body.details : {};
  const message = typeof body.message === 'string' ? body.message : error.message;
  return new EulenApiError({
    status: error.status,
    errorCode: body.error_code,
    message,
    details,
    retryAfterSeconds: error.retryAfterSeconds,
  });
}
