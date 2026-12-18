/**
 * Every LNURL flow is two-phase, and the phases live on opposite sides of the wallet:
 * 1. resolveAddress() — decode LNURL / convert lightning address, fetch its params
 * 2. callLnurlPay() — send an amount, receive a BOLT11 invoice to pay (LUD-06)
 *    callLnurlWithdraw() — send a BOLT11 invoice, receive sats (LUD-03)
 */

import { logger, urlOriginForLog } from '../../utils/logger';
import {
  decodeBolt11,
  getAmountMsat,
  getExpiryDate,
  getNetworkPrefix,
  MAINNET_BOLT11_PREFIX,
} from '../address/bolt11';
import { decodeLnurlToUrl, isAllowedLnurlUrl } from '../address/lightningUri';
import { isValidLightningAddressFormat } from '../address/patterns';
import { errorMessage } from '../errors/errorMessage';
import { truncateChars } from '../errors/truncateChars';
import { LnurlException, LnurlFailure } from './lnurlErrors';
import type {
  LnurlParseResult,
  LnurlPayParams,
  LnurlPayResult,
  LnurlWithdrawParams,
} from './lnurl.types';
import {
  lnurlError,
  parseLnurlPayParams,
  parseLnurlPayResult,
  parseLnurlWithdrawParams,
  satsToMillisats,
} from './lnurl.types';

const LOG_TAG = 'LnurlService';

/** Timeout for LNURL HTTP requests (15 seconds) */
const LNURL_FETCH_TIMEOUT_MS = 15_000;

/** Withdraw callbacks routinely take far longer to answer than a params fetch. */
const LNURL_WITHDRAW_TIMEOUT_MS = 20_000;

/** Allows for a phone clock that runs fast. */
const INVOICE_EXPIRY_GRACE_SECONDS = 60;

const disallowedCallbackReason = (kind: 'pay' | 'withdraw'): string =>
  `LNURL-${kind} callback must be https, or http to a .onion host`;

/** Keeps a hostile or verbose LNURL service from blowing up the error line it lands in. */
const MAX_SERVICE_REASON_LENGTH = 200;

// The reason is whatever the remote service chose to send, so it is bounded and type-checked.
const serviceRejection = (json: { reason?: unknown }, fallback = 'Unknown error'): LnurlException =>
  new LnurlException(
    LnurlFailure.ServiceRejected,
    typeof json.reason === 'string' && json.reason
      ? truncateChars(json.reason, MAX_SERVICE_REASON_LENGTH)
      : fallback,
  );

// Transport failures are already converted in fetchJson, so anything left is ours or a bad body.
const asLnurlException = (error: unknown, fallback: LnurlFailure): LnurlException =>
  error instanceof LnurlException
    ? error
    : new LnurlException(fallback, errorMessage(error), { cause: error });

async function readJson(response: Response, failure: LnurlFailure) {
  try {
    return await response.json();
  } catch {
    throw new LnurlException(failure, 'Response is not JSON');
  }
}

/**
 * Regex to extract user and domain from a lightning address.
 */
const LIGHTNING_ADDRESS_REGEX = /^([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})$/;

class LnurlService {
  /**
   * A JSON GET with an abort timeout, cleared on every exit — including a rejected fetch,
   * which otherwise leaves the timer armed until it fires.
   */
  private async fetchJson(url: string, timeoutMs: number): Promise<Response> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'AbortError';
      throw new LnurlException(
        timedOut ? LnurlFailure.Timeout : LnurlFailure.Unreachable,
        errorMessage(error),
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /**
   * Convert a lightning address (user@domain.com) to a well-known LNURL-pay endpoint.
   */
  convertLightningAddressToUrl(address: string): string | null {
    const match = address.match(LIGHTNING_ADDRESS_REGEX);
    if (!match || match.length < 3) {
      return null;
    }

    const user = match[1];
    const domain = match[2];
    const url = `https://${domain}/.well-known/lnurlp/${user}`;
    logger.debug(LOG_TAG, `Lightning address resolved to: ${url}`);
    return url;
  }

  /**
   * Fetch LNURL parameters from a resolved URL. Recognises LUD-06 `payRequest` and
   * LUD-03 `withdrawRequest`; any other tag resolves to an error naming the tag.
   */
  async fetchParams(url: string): Promise<LnurlParseResult> {
    try {
      const response = await this.fetchJson(url, LNURL_FETCH_TIMEOUT_MS);

      // A service's reason for refusing comes with a non-2xx status as often as with a 200,
      // so the body is read either way.
      const json = await response.json().catch(() => null);

      if (json?.status === 'ERROR') {
        throw serviceRejection(json);
      }
      if (!response.ok) {
        throw new LnurlException(
          LnurlFailure.AddressNotResolved,
          `Server returned ${response.status}`,
        );
      }
      if (json === null) {
        throw new LnurlException(LnurlFailure.InvalidResponse, 'Response is not JSON');
      }

      if (!json.tag) {
        throw new LnurlException(LnurlFailure.InvalidResponse, 'Response missing tag field');
      }

      if (json.tag === 'withdrawRequest') {
        const withdrawParams = parseLnurlWithdrawParams(json);

        if (!withdrawParams.callback) {
          throw new LnurlException(
            LnurlFailure.InvalidResponse,
            'LNURL-withdraw response missing callback URL',
          );
        }
        if (!withdrawParams.k1) {
          throw new LnurlException(
            LnurlFailure.InvalidResponse,
            'LNURL-withdraw response missing k1',
          );
        }
        this.assertAllowedCallback('withdraw', withdrawParams.callback);

        logger.debug(LOG_TAG, 'Fetched LNURL-withdraw params', {
          minSats: withdrawParams.minWithdrawableSats,
          maxSats: withdrawParams.maxWithdrawableSats,
          isFixed: withdrawParams.isFixedAmount,
        });

        return { kind: 'withdraw', withdrawParams };
      }

      if (json.tag !== 'payRequest') {
        throw new LnurlException(
          LnurlFailure.UnsupportedType,
          `Unsupported LNURL type: ${json.tag}`,
        );
      }

      const payParams = parseLnurlPayParams(json);

      if (!payParams.callback) {
        throw new LnurlException(
          LnurlFailure.InvalidResponse,
          'LNURL-pay response missing callback URL',
        );
      }
      this.assertAllowedCallback('pay', payParams.callback);

      logger.debug(LOG_TAG, 'Fetched LNURL-pay params', {
        minSats: payParams.minSendableSats,
        maxSats: payParams.maxSendableSats,
        isFixed: payParams.isFixedAmount,
      });

      return { kind: 'pay', payParams };
    } catch (error) {
      const message = `Failed to fetch LNURL params from ${urlOriginForLog(url)}`;
      // An LnurlException is an outcome the service chose (an unknown user, a refusal), not a fault.
      if (error instanceof LnurlException) {
        logger.warn(LOG_TAG, message, error);
      } else {
        logger.error(LOG_TAG, message, error);
      }
      return lnurlError(asLnurlException(error, LnurlFailure.InvalidResponse));
    }
  }

  /**
   * Call the LNURL-pay callback to get a BOLT11 invoice for the given amount.
   *
   * @returns Full LNURL-pay callback result (invoice + successAction + disposable).
   *   Callers must read `result.pr` for the invoice and `result.successAction`
   *   for any LUD-09 post-payment action.
   * @throws LnurlException if the callback fails, its response is invalid, or the invoice mismatches
   */
  async callLnurlPay(params: {
    payParams: LnurlPayParams;
    amountSatoshis: number;
    /**
     * Optional LUD-12 comment. The caller is responsible for truncating to
     * `payParams.commentAllowed`. Whitespace-only strings are ignored.
     */
    comment?: string;
  }): Promise<LnurlPayResult> {
    const { payParams, amountSatoshis, comment } = params;

    if (!payParams.callback) {
      throw new LnurlException(LnurlFailure.InvoiceRetrieval, 'LNURL-pay callback URL is missing');
    }
    this.assertAllowedCallback('pay', payParams.callback);

    const amountMillisats = satsToMillisats(amountSatoshis);

    // Build the callback URL by appending query params to the raw callback string.
    // We deliberately avoid `new URL()` here: React Native's built-in URL appends a
    // trailing slash to the path (".../callback" → ".../callback/"), which makes
    // strict servers (e.g. the Aqua/Ankara LNURL endpoint) 404. Concatenating leaves
    // the path untouched.
    const queryParts = [`amount=${amountMillisats}`];

    // Forward a comment only if the provider advertised commentAllowed (LUD-12),
    // truncated to its max.
    const commentMax = payParams.commentAllowed;
    const trimmedComment = comment?.trim();
    const forwardedComment =
      commentMax > 0 && trimmedComment ? trimmedComment.slice(0, commentMax) : null;
    if (forwardedComment) {
      queryParts.push(`comment=${encodeURIComponent(forwardedComment)}`);
    }
    // The callback may already carry query params (LUD-06) — append accordingly.
    const separator = payParams.callback.includes('?') ? '&' : '?';
    const callbackUrl = `${payParams.callback}${separator}${queryParts.join('&')}`;

    logger.log(LOG_TAG, `Calling LNURL-pay callback for ${amountSatoshis} sats`);
    logger.debug(LOG_TAG, `Callback URL: ${urlOriginForLog(callbackUrl)}`);

    try {
      const response = await this.fetchJson(callbackUrl, LNURL_FETCH_TIMEOUT_MS);

      if (!response.ok) {
        throw new LnurlException(
          LnurlFailure.InvoiceRetrieval,
          `LNURL-pay callback returned ${response.status}`,
        );
      }

      const json = await readJson(response, LnurlFailure.InvoiceRetrieval);

      if (json.status === 'ERROR') {
        throw serviceRejection(json, 'LNURL-pay callback returned an error');
      }

      const result = parseLnurlPayResult(json);

      if (!result.pr) {
        throw new LnurlException(
          LnurlFailure.InvoiceRetrieval,
          'LNURL-pay callback did not return an invoice',
        );
      }

      this.assertInvoiceMatchesRequest(result.pr, amountMillisats);

      logger.log(LOG_TAG, 'Got invoice from LNURL-pay callback');

      return result;
    } catch (error) {
      const lnurlException = asLnurlException(error, LnurlFailure.InvalidResponse);
      logger.error(LOG_TAG, `LNURL-pay callback failed: ${lnurlException.message}`);
      throw lnurlException;
    }
  }

  private assertAllowedCallback(kind: 'pay' | 'withdraw', callback: string): void {
    if (!isAllowedLnurlUrl(callback)) {
      throw new LnurlException(LnurlFailure.InsecureCallback, disallowedCallbackReason(kind));
    }
  }

  /** No check here stops a compromised service from returning its own invoice for the same amount. */
  private assertInvoiceMatchesRequest(invoice: string, amountMillisats: number): void {
    const decoded = decodeBolt11(invoice);
    if (!decoded) {
      throw new LnurlException(
        LnurlFailure.InvoiceMismatch,
        'LNURL-pay callback returned an invalid invoice',
      );
    }

    const network = getNetworkPrefix(decoded);
    if (network !== MAINNET_BOLT11_PREFIX) {
      logger.error(
        LOG_TAG,
        `Invoice network mismatch: expected ${MAINNET_BOLT11_PREFIX}, got ${network}`,
      );
      throw new LnurlException(
        LnurlFailure.InvoiceMismatch,
        'LNURL-pay invoice is for another network',
      );
    }

    if (Math.floor(Date.now() / 1000) > getExpiryDate(decoded) + INVOICE_EXPIRY_GRACE_SECONDS) {
      throw new LnurlException(LnurlFailure.InvoiceMismatch, 'LNURL-pay invoice has expired');
    }

    const invoiceMsat = getAmountMsat(decoded);
    if (!invoiceMsat) {
      throw new LnurlException(
        LnurlFailure.InvoiceMismatch,
        'LNURL-pay callback returned invoice with no amount',
      );
    }

    if (BigInt(invoiceMsat) !== BigInt(amountMillisats)) {
      logger.error(
        LOG_TAG,
        `Invoice amount mismatch: expected ${amountMillisats} msat, got ${invoiceMsat} msat`,
      );
      throw new LnurlException(
        LnurlFailure.InvoiceMismatch,
        'LNURL-pay invoice amount does not match requested amount',
      );
    }
  }

  /**
   * Resolve a lightning address or LNURL string to its LNURL parameters.
   * Convenience method that handles both formats.
   *
   * @param input Lightning address (user@domain.com) or LNURL string (lnurl1...)
   */
  async resolveAddress(input: string): Promise<LnurlParseResult> {
    const trimmed = input.trim();

    if (isValidLightningAddressFormat(trimmed)) {
      const url = this.convertLightningAddressToUrl(trimmed);
      if (!url) {
        return lnurlError(
          new LnurlException(LnurlFailure.NotLnurl, 'Invalid lightning address format'),
        );
      }
      logger.log(LOG_TAG, 'Resolving lightning address');
      return this.fetchParams(url);
    }

    const lnurlUrl = decodeLnurlToUrl(trimmed);
    if (lnurlUrl) {
      logger.log(LOG_TAG, `Decoded LNURL to: ${urlOriginForLog(lnurlUrl)}`);
      return this.fetchParams(lnurlUrl);
    }

    return lnurlError(
      new LnurlException(LnurlFailure.NotLnurl, 'Input is not a valid lightning address or LNURL'),
    );
  }

  /**
   * LUD-03 redeem: hand the voucher's callback an invoice to pay, keyed by its single-use `k1`.
   *
   * A `{status:"OK"}` here only means the service accepted the invoice, never that it paid —
   * callers must wait on the swap itself for that. Withdraw services are also routinely slow
   * enough to blow the timeout on calls that did succeed, so a timeout resolves as accepted
   * rather than failing a redeem that is already in flight.
   *
   * @throws LnurlException; a timeout resolves instead.
   */
  async callLnurlWithdraw(params: {
    withdrawParams: LnurlWithdrawParams;
    invoice: string;
  }): Promise<void> {
    const { withdrawParams, invoice } = params;

    this.assertAllowedCallback('withdraw', withdrawParams.callback);

    const url = new URL(withdrawParams.callback);
    url.searchParams.set('k1', withdrawParams.k1);
    url.searchParams.set('pr', invoice);

    try {
      const response = await this.fetchJson(url.toString(), LNURL_WITHDRAW_TIMEOUT_MS);

      // The reason for a rejected redeem is in the body, which is served with a non-2xx
      // status as often as with a 200, so the body is read either way.
      const json = await response.json().catch(() => null);

      if (json?.status === 'ERROR') {
        throw serviceRejection(json);
      }
      if (!response.ok) {
        throw new LnurlException(LnurlFailure.WithdrawFailed, `Server returned ${response.status}`);
      }

      logger.log(LOG_TAG, 'LNURL-withdraw callback accepted the invoice');
    } catch (error) {
      if (error instanceof LnurlException && error.failure === LnurlFailure.Timeout) {
        logger.warn(LOG_TAG, 'LNURL-withdraw callback timed out — treating as accepted');
        return;
      }
      throw asLnurlException(error, LnurlFailure.InvalidResponse);
    }
  }
}

export const lnurlService = new LnurlService();
