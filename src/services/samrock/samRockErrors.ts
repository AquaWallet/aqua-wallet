import type { ParseKeys, TFunction } from 'i18next';
import type { ErrorLocalizationContext, LocalizableError } from '../errors/LocalizableError';
import { truncateChars } from '../errors/truncateChars';

export type SamRockErrorReason =
  | 'missingWalletData'
  | 'rateLimited'
  | 'ambiguous'
  | 'otpExpired'
  | 'setupRejected'
  | 'serverRejected';

export type SamRockRetry = 'inPlace' | 'rescan';

const HEADLINE_KEYS: Record<SamRockErrorReason, ParseKeys> = {
  missingWalletData: 'samRockErrorMissingWalletData',
  rateLimited: 'samRockErrorRateLimited',
  ambiguous: 'samRockErrorAmbiguous',
  otpExpired: 'samRockErrorOtpExpired',
  setupRejected: 'samRockErrorSetupRejected',
  serverRejected: 'samRockErrorServerRejected',
};

// A 200, a 404 or a 400 means the code is spent or can never work: only a new code helps.
const RETRY_BY_REASON: Record<SamRockErrorReason, SamRockRetry> = {
  missingWalletData: 'inPlace',
  rateLimited: 'inPlace',
  ambiguous: 'inPlace',
  otpExpired: 'rescan',
  setupRejected: 'rescan',
  serverRejected: 'rescan',
};

// The failure sheet has no scroll, so the whole Details block is bounded.
export const SAMROCK_DETAIL_MAX_CHARS = 300;

export function formatSamRockServerDetail(t: TFunction, host: string, serverText: string): string {
  const detail = `${t('samRockMessageFromHost', { host })}\n${serverText}`;
  return detail.length > SAMROCK_DETAIL_MAX_CHARS
    ? `${truncateChars(detail, SAMROCK_DETAIL_MAX_CHARS - 1)}…`
    : detail;
}

export class SamRockError extends Error implements LocalizableError {
  readonly reason: SamRockErrorReason;
  // logger JSON.stringifies every argument into the exportable history; a #private
  // field is not an own enumerable property, so server text and host cannot leak that way.
  readonly #detail?: string;
  readonly #serverHost?: string;

  /** Pass `serverHost` only when `detail` is text written by that server. */
  constructor(reason: SamRockErrorReason, detail?: string, serverHost?: string) {
    super(`SamRock setup failed: ${reason}`);
    this.name = 'SamRockError';
    this.reason = reason;
    this.#detail = detail;
    this.#serverHost = serverHost;
  }

  get retry(): SamRockRetry {
    return RETRY_BY_REASON[this.reason];
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t(HEADLINE_KEYS[this.reason]);
  }

  toLocalizedDetail({ t }: ErrorLocalizationContext): string | undefined {
    if (this.#detail === undefined) {
      return undefined;
    }
    return this.#serverHost === undefined
      ? this.#detail
      : formatSamRockServerDetail(t, this.#serverHost, this.#detail);
  }
}
