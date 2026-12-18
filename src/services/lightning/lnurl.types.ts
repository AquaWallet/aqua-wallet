/**
 * LNURL spec uses millisatoshis for min/max amounts. Conversion helpers below
 * are LNURL-protocol-specific (millisats ↔ sats), NOT asset-precision
 * conversions, so they don't go through the asset unit converters.
 */

// LnurlPayParams / LnurlWithdrawParams are defined in address/types.ts to avoid circular deps
import type { LnurlPayParams, LnurlWithdrawParams } from '../address/types';
export type { LnurlPayParams, LnurlWithdrawParams } from '../address/types';
import type { LnurlException } from './lnurlErrors';

export const millisatsToSats = (millisats: number): number => Math.floor(millisats / 1000);

export const satsToMillisats = (sats: number): number => sats * 1000;

export interface LnurlPaySuccessAction {
  tag: string | null;
  description: string | null;
  url: string | null;
  message: string | null;
}

export interface LnurlPayResult {
  /** BOLT11 invoice string */
  pr: string;
  successAction: LnurlPaySuccessAction | null;
  disposable: boolean;
}

/**
 * The three mutually exclusive outcomes of resolving an LNURL. Modelled as a union so a
 * withdraw voucher can never be mistaken for a payable destination by a `payParams` check.
 */
export type LnurlParseResult =
  | { kind: 'pay'; payParams: LnurlPayParams }
  | { kind: 'withdraw'; withdrawParams: LnurlWithdrawParams }
  | { kind: 'error'; error: LnurlException };

export function lnurlError(error: LnurlException): LnurlParseResult {
  return { kind: 'error', error };
}

export function parseLnurlPayParams(json: Record<string, unknown>): LnurlPayParams {
  const minSendable = (json.minSendable as number) ?? 0;
  const maxSendable = (json.maxSendable as number) ?? 0;
  const commentAllowed = (json.commentAllowed as number) ?? 0;
  return {
    tag: json.tag as string,
    callback: json.callback as string,
    minSendable,
    maxSendable,
    metadata: (json.metadata as string) ?? null,
    minSendableSats: millisatsToSats(minSendable),
    maxSendableSats: millisatsToSats(maxSendable),
    isFixedAmount: minSendable === maxSendable,
    commentAllowed: commentAllowed > 0 ? commentAllowed : 0,
  };
}

export function parseLnurlWithdrawParams(json: Record<string, unknown>): LnurlWithdrawParams {
  const minWithdrawable = (json.minWithdrawable as number) ?? 0;
  const maxWithdrawable = (json.maxWithdrawable as number) ?? 0;
  return {
    tag: json.tag as string,
    callback: json.callback as string,
    k1: (json.k1 as string) ?? '',
    minWithdrawable,
    maxWithdrawable,
    defaultDescription: (json.defaultDescription as string) ?? null,
    minWithdrawableSats: millisatsToSats(minWithdrawable),
    maxWithdrawableSats: millisatsToSats(maxWithdrawable),
    isFixedAmount: minWithdrawable === maxWithdrawable,
  };
}

export function parseLnurlPayResult(json: Record<string, unknown>): LnurlPayResult {
  const successActionJson = json.successAction as Record<string, unknown> | null;
  return {
    pr: json.pr as string,
    successAction: successActionJson
      ? {
          tag: (successActionJson.tag as string) ?? null,
          description: (successActionJson.description as string) ?? null,
          url: (successActionJson.url as string) ?? null,
          message: (successActionJson.message as string) ?? null,
        }
      : null,
    disposable: (json.disposable as boolean) ?? false,
  };
}
