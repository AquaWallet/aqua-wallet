/**
 * SideSwap atomic-swap verification
 *
 * Pure checks run before trusting/signing a SideSwap-provided PSET.
 */

import { Asset } from '../../wallet/types';
import type { SwapQuote } from '../types';
import type { SwapStartWebResult } from '../sideswap';
import type { GdkPsbtDetails } from '../../gdk/models/GdkConfig';

const SIDESWAP_DOMAIN = 'sideswap.io';

/**
 * Whether `url` is an HTTPS endpoint on the SideSwap service origin. Used to allowlist
 * the order's `upload_url` before posting wallet inputs / a signed PSET to it.
 */
export function isTrustedSideswapUploadUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  return host === SIDESWAP_DOMAIN || host.endsWith(`.${SIDESWAP_DOMAIN}`);
}

/**
 * Shared "no worse than what was confirmed" check: the server must not take more than the
 * approved send amount, nor pay out less than the approved receive amount.
 */
function isNoWorseThanConfirmed(
  server: { sendAmount: number; receiveAmount: number },
  confirmed: { sendAmount: number; receiveAmount: number },
): boolean {
  return (
    server.sendAmount <= confirmed.sendAmount && server.receiveAmount >= confirmed.receiveAmount
  );
}

export function verifySwapOrderAgainstUserInput(
  serverSuppliedOrder: SwapStartWebResult,
  userInputQuote: SwapQuote,
): boolean {
  return (
    serverSuppliedOrder.send_asset === userInputQuote.sendAsset.toLiquidId() &&
    serverSuppliedOrder.recv_asset === userInputQuote.receiveAsset.toLiquidId() &&
    isNoWorseThanConfirmed(
      {
        sendAmount: serverSuppliedOrder.send_amount,
        receiveAmount: serverSuppliedOrder.recv_amount,
      },
      { sendAmount: userInputQuote.sendAmount, receiveAmount: userInputQuote.receiveAmount },
    )
  );
}

/**
 * Market execute fallback: after `get_quote` fails on the Review-locked quote, a fresh
 * Success may be acquired. Refuse it unless it is no worse than what the user confirmed.
 */
export function verifyMarketQuoteAgainstConfirmedAmounts(
  fresh: { deliverAmount: number; receiveAmount: number },
  confirmed: { sendAmount: number; receiveAmount: number },
): boolean {
  return isNoWorseThanConfirmed(
    { sendAmount: fresh.deliverAmount, receiveAmount: fresh.receiveAmount },
    confirmed,
  );
}

/**
 * Fields needed to check a PSET's wallet effect against an accepted atomic quote.
 * Instant Swaps pass `SwapStartWebResult`; market maps its quote amounts into this shape.
 */
export interface SwapPsetDeltaOrder {
  send_asset: string;
  recv_asset: string;
  send_amount: number;
  recv_amount: number;
}

/**
 * `details.satoshi` is GDK's signed per-asset wallet effect (negative = leaving).
 * The network fee is always paid in L-BTC, so it's the only asset that gets an
 * allowance beyond `order.send_amount`.
 *
 * Also requires the send asset to actually leave (`sendDelta < 0`) so a PSET with
 * unmatched taker inputs (delta 0) is rejected. Net leave may be slightly under
 * `send_amount` when fee/change split differently — that is allowed by the upper bound.
 */
export function isSwapPsetDeltaApproved(
  details: GdkPsbtDetails,
  order: SwapPsetDeltaOrder,
): boolean {
  const delta = details.satoshi;
  if (!delta || Object.keys(delta).length === 0) {
    return false;
  }
  const fee = details.fee ?? 0;
  const received = delta[order.recv_asset] ?? 0;
  if (received < order.recv_amount) {
    return false;
  }

  const sendDelta = delta[order.send_asset] ?? 0;
  if (sendDelta >= 0) {
    return false;
  }

  for (const [assetId, signedDelta] of Object.entries(delta)) {
    const leaving = -signedDelta; // positive = this asset is leaving the wallet
    const allowedToLeave =
      (assetId === order.send_asset ? order.send_amount : 0) +
      (Asset.fromLiquidId(assetId).isLBTC() ? fee : 0);
    if (leaving > allowedToLeave) {
      return false;
    }
  }
  return true;
}
