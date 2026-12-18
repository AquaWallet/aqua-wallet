import type { ParseKeys } from 'i18next';
import { connectionAwareHeadline, sampleDeviceOffline } from '../errors/connectionAwareHeadline';
import type { ErrorLocalizationContext, LocalizableError } from '../errors/LocalizableError';

export enum LnurlFailure {
  Unreachable = 'unreachable',
  Timeout = 'timeout',
  InvalidResponse = 'invalidResponse',
  /** The params endpoint answered with a non-2xx: on many services, a mistyped Lightning address. */
  AddressNotResolved = 'addressNotResolved',
  UnsupportedType = 'unsupportedType',
  InsecureCallback = 'insecureCallback',
  /** The service answered with its own error; the detail is its text, verbatim. */
  ServiceRejected = 'serviceRejected',
  InvoiceRetrieval = 'invoiceRetrieval',
  InvoiceMismatch = 'invoiceMismatch',
  WithdrawFailed = 'withdrawFailed',
  NotLnurl = 'notLnurl',
}

const HEADLINE_KEYS: Record<LnurlFailure, ParseKeys> = {
  [LnurlFailure.Unreachable]: 'lnurlServiceUnreachable',
  [LnurlFailure.Timeout]: 'lnurlServiceUnreachable',
  [LnurlFailure.InvalidResponse]: 'lnurlInvalidResponse',
  [LnurlFailure.AddressNotResolved]: 'sendAddressResolveLightningFailed',
  [LnurlFailure.UnsupportedType]: 'lnurlUnsupportedType',
  [LnurlFailure.InsecureCallback]: 'lnurlInsecureCallback',
  [LnurlFailure.ServiceRejected]: 'lnurlCallbackRejected',
  [LnurlFailure.InvoiceRetrieval]: 'lnurlpInvoiceRetrievalError',
  [LnurlFailure.InvoiceMismatch]: 'lnurlInvoiceMismatch',
  [LnurlFailure.WithdrawFailed]: 'lnurlwGeneralError',
  [LnurlFailure.NotLnurl]: 'sendAddressResolveLightningFailed',
};

const TRANSPORT_FAILURES: ReadonlySet<LnurlFailure> = new Set([
  LnurlFailure.Unreachable,
  LnurlFailure.Timeout,
]);

/** The message is the technical detail; the user sees the translated failure above it. */
export class LnurlException extends Error implements LocalizableError {
  readonly deviceOffline: boolean;

  constructor(readonly failure: LnurlFailure, detail: string, options?: ErrorOptions) {
    super(detail, options);
    this.name = 'LnurlException';
    this.deviceOffline = TRANSPORT_FAILURES.has(failure) && sampleDeviceOffline();
  }

  toLocalizedMessage(ctx: ErrorLocalizationContext): string {
    return this.deviceOffline
      ? connectionAwareHeadline(ctx, true)
      : ctx.t(HEADLINE_KEYS[this.failure]);
  }

  toLocalizedDetail(): string {
    return this.message;
  }
}
