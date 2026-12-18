/**
 * Ghost rows are placeholders synthesized from a SwapOrder for a swap that has
 * no real transaction in GDK's list yet. Atomic swaps show a ghost only for the
 * brief post-execution gap while GDK indexes the on-chain tx (bounded by
 * ATOMIC_GHOST_WINDOW_MS below). Peg orders show a ghost for their whole active
 * lifecycle (any ACTIVE_STATUSES state, e.g. awaiting/confirming the deposit)
 * up through the payout tx being indexed — not just an indexing lag. Without
 * this, the swap would be missing from the list for that entire window.
 */

import { useState, useEffect, useMemo } from 'react';
import { Asset, AssetId } from '../../wallet/types';
import { utilsService } from '../../utils/UtilsService';
import { DisplayUnit } from '../../utils/units';
import { CurrencyCode } from '../../utils/types';
import type { ExchangeRateData } from '../../price/exchangeTypes';
import { formatTransactionFiat, parseTxHashKey, transactionSignMode } from '../displayUtils';
import { TransactionType, type Transaction } from '../types';
import { swapOrderStorage } from '../../swap/SwapOrderStorage';
import { makeQuerySubscribable, TABLES } from '../../database';
import { getOrderProviderName, ghostTxId, isSwapOrderFailed } from '../../swap/swapOrderUtils';
import { swapFeeBreakdownFromOrder } from '../../swap/swapFeeBreakdown';
import type { SwapOrder } from '../../database/models/SwapOrder';
import { useGhostExpiry } from './useGhostExpiry';

// How far back to consider completed atomic swaps as ghost candidates. The
// indexing gap is seconds; this only bounds the stale-ghost edge case.
const ATOMIC_GHOST_WINDOW_MS = 30 * 60 * 1000;

/**
 * Fields shared by every ghost swap row, regardless of type. `amount` is the
 * true signed amount the row displays (drives the fiat value). What stays in
 * the specific builders: id/type, amount/ticker fields, and the peg-only
 * deposit fields.
 */
function buildGhostBase(
  order: SwapOrder,
  asset: Asset,
  displayUnit: DisplayUnit,
  rate: ExchangeRateData | null,
  amount: number,
  type: TransactionType,
) {
  const fromAsset = Asset.fromId(order.fromAsset as AssetId);
  const toAsset = Asset.fromId(order.toAsset as AssetId);

  return {
    timestamp: order.createdAt.getTime(),
    fiatAmount: formatTransactionFiat(amount, asset, rate, { sign: transactionSignMode(type) }),
    fiatAmountUnsigned: formatTransactionFiat(amount, asset, rate, { sign: 'never' }),
    isPending: true,
    asset,
    blockHeight: 0,
    confirmations: 0,
    fromAsset,
    toAsset,
    fromAssetTicker: utilsService.units.getAssetUnitLabel(fromAsset, displayUnit),
    toAssetTicker: utilsService.units.getAssetUnitLabel(toAsset, displayUnit),
    provider: getOrderProviderName(order),
    serviceType: order.serviceType,
    orderId: order.orderId,
    // The fees are already known from the order even though no transaction exists yet — a
    // pending row that shows no fee at all reads as "this one is free".
    feeBreakdown: swapFeeBreakdownFromOrder(order) ?? undefined,
  };
}

/**
 * Build a ghost PEG Transaction (receive-side placeholder) from a SwapOrder.
 * Amounts are shown exact, not as estimates: peg-in withholds max(minimum, percent) and peg-out
 * is sized from the order's quoted rate, so both are known before the payout tx is indexed.
 */
function buildPegGhost(
  order: SwapOrder,
  asset: Asset,
  displayUnit: DisplayUnit,
  currency: CurrencyCode,
  rate: ExchangeRateData | null,
): Transaction {
  const settleAmount = Number(order.settleAmount) || 0;
  const depositSats = Number(order.depositAmount);
  const depositAmount = Number.isFinite(depositSats) && depositSats > 0 ? depositSats : undefined;

  const base = buildGhostBase(order, asset, displayUnit, rate, settleAmount, TransactionType.PEG);
  const failed = isSwapOrderFailed(order);
  const sign = transactionSignMode(TransactionType.PEG);

  // What left the wallet — same figure the real row shows, so replacing the ghost does not move
  // the number. Negated at use: this leg is always an outflow.
  // `?? depositAmount` is dead code today: depositAmount and the fields feeBreakdown is built
  // from (settleAmount, depositNetworkFee) are written atomically in swapOrderStorage.save(),
  // so feeBreakdown is never null while depositAmount is set. Kept only as a defensive fallback
  // for legacy/pre-migration rows.
  const outflow = base.feeBreakdown?.outflow ?? depositAmount;

  const settleFormatted = utilsService.format.crypto(settleAmount, asset, displayUnit, currency, {
    sign,
  });
  const settleCompactFormatted = utilsService.format.crypto(
    settleAmount,
    asset,
    displayUnit,
    currency,
    { sign, compactStablecoin: true },
  );

  return {
    ...base,
    // Adopt the real payout txhash the moment the order knows it, so the row
    // keeps its identity (no remount / re-animation) when GDK indexes the tx.
    id: order.payoutTxHash ?? ghostTxId(order),
    type: TransactionType.PEG,
    amount: settleAmount,
    amountFormatted: settleFormatted,
    amountCompactFormatted: settleCompactFormatted,
    fromAmount: outflow === undefined ? undefined : -outflow,
    fromAmountFormatted:
      outflow === undefined
        ? undefined
        : utilsService.format.crypto(-outflow, base.fromAsset, displayUnit, currency),
    toAmount: settleAmount,
    toAmountFormatted: utilsService.format.crypto(
      settleAmount,
      base.toAsset,
      displayUnit,
      currency,
      { sign: 'always' },
    ),
    depositAddress: order.depositAddress,
    isPending: !failed,
    isFailed: failed,
  };
}

/**
 * Build a ghost SWAP Transaction from an atomic-swap SwapOrder. Amounts are
 * exact (the swap already executed). The row appears in both asset lists; the
 * displayed `amount` is the display-asset's delta (negative on the send side,
 * positive on the receive side) to mirror the real GDK swap tx.
 */
function buildAtomicGhost(
  order: SwapOrder,
  asset: Asset,
  displayUnit: DisplayUnit,
  currency: CurrencyCode,
  rate: ExchangeRateData | null,
): Transaction {
  const depositAmount = Number(order.depositAmount) || 0; // sent (fromAsset units)
  const settleAmount = Number(order.settleAmount) || 0; // received (toAsset units)

  const isFromSide = asset.id === order.fromAsset;
  const displayAmount = isFromSide ? depositAmount : settleAmount;
  const signedAmount = isFromSide ? -displayAmount : displayAmount;

  const base = buildGhostBase(order, asset, displayUnit, rate, signedAmount, TransactionType.SWAP);

  return {
    ...base,
    // Adopt the real on-chain txhash the moment the order knows it, so the row keeps its
    // identity (no remount / re-animation) when GDK indexes the tx. The fallback is a guard:
    // getRecentAtomicSwapsForAsset only returns orders that already have onchainTxHash.
    id: order.onchainTxHash ?? ghostTxId(order),
    type: TransactionType.SWAP,
    amount: signedAmount,
    amountFormatted: utilsService.format.crypto(signedAmount, asset, displayUnit, currency, {
      sign: 'auto',
    }),
    amountCompactFormatted: utilsService.format.crypto(signedAmount, asset, displayUnit, currency, {
      sign: 'auto',
      compactStablecoin: true,
    }),
    // From-leg is always an outflow, to-leg always an inflow — sign accordingly.
    fromAmount: -depositAmount,
    fromAmountFormatted: utilsService.format.crypto(
      -depositAmount,
      base.fromAsset,
      displayUnit,
      currency,
    ),
    toAmount: settleAmount,
    toAmountFormatted: utilsService.format.crypto(
      settleAmount,
      base.toAsset,
      displayUnit,
      currency,
      { sign: 'always' },
    ),
  };
}

export function buildGhostSwapTransaction(
  order: SwapOrder,
  asset: Asset,
  displayUnit: DisplayUnit,
  currency: CurrencyCode,
  rate: ExchangeRateData | null,
): Transaction {
  return order.isPegOrder
    ? buildPegGhost(order, asset, displayUnit, currency, rate)
    : buildAtomicGhost(order, asset, displayUnit, currency, rate);
}

/**
 * Returns ghost swap rows (peg + atomic) for the given asset, filtering out any
 * order whose real tx GDK already knows (dedup by tx hash against `txHashKey`).
 *
 * @param txHashKey - Comma-joined tx hashes already known to GDK
 * @param walletId - Current wallet ID (scopes orders so ghosts don't leak across wallets)
 */
export function useGhostSwapTransactions(
  asset: Asset,
  txHashKey: string,
  displayUnit: DisplayUnit,
  rate: ExchangeRateData | null,
  walletId?: string,
): Transaction[] {
  const isUnknown = asset.isUnknown();
  const [orders, setOrders] = useState<SwapOrder[]>([]);

  const realTxHashes = useMemo(() => parseTxHashKey(txHashKey), [txHashKey]);

  // Re-render at the earliest atomic-ghost expiry so stale ghosts drop while mounted
  const now = useGhostExpiry(
    orders.filter(o => !o.isPegOrder).map(o => o.createdAt.getTime() + ATOMIC_GHOST_WINDOW_MS),
  );

  // Re-runs on every swap_orders write, not just for freshness: the write that gives a
  // ghost row its real tx hash also re-keys the note saved under the ghost id, so any lag
  // here leaves the row and its note disagreeing about which id they live under.
  useEffect(() => {
    if (isUnknown) return;

    const subscription = makeQuerySubscribable([TABLES.swapOrders], async () => {
      const createdAfter = Date.now() - ATOMIC_GHOST_WINDOW_MS;
      const [pegs, atomics] = await Promise.all([
        swapOrderStorage.getActivePegOrdersForAsset(asset.id, walletId),
        swapOrderStorage.getRecentAtomicSwapsForAsset(asset.id, createdAfter, walletId),
      ]);
      return [...pegs, ...atomics];
    }).subscribe(setOrders);

    return () => subscription.unsubscribe();
  }, [asset.id, isUnknown, walletId]);

  const swapGhostTxs = useMemo(() => {
    if (orders.length === 0) return [];

    const currency = rate?.currency ?? CurrencyCode.USD;
    const result: Transaction[] = [];

    for (const order of orders) {
      // Skip once GDK has the real tx (payout for pegs, on-chain for both)
      if (order.payoutTxHash && realTxHashes.has(order.payoutTxHash)) continue;
      if (order.onchainTxHash && realTxHashes.has(order.onchainTxHash)) continue;

      const settle = Number(order.settleAmount);
      const deposit = Number(order.depositAmount);
      if (order.isPegOrder) {
        // Pegs need a known receive amount (e.g. direct peg-in awaits the BTC deposit)
        if (!Number.isFinite(settle) || settle <= 0) continue;
      } else {
        // Atomic swaps: the from-side row renders from depositAmount, the
        // to-side from settleAmount — either is enough to build the ghost.
        if (!(deposit > 0 || settle > 0)) continue;
        // The DB query bounds age only at fetch time; re-check here so a
        // statically mounted screen drops the ghost once the window passes.
        if (now - order.createdAt.getTime() >= ATOMIC_GHOST_WINDOW_MS) continue;
      }

      result.push(buildGhostSwapTransaction(order, asset, displayUnit, currency, rate));
    }

    return result;
  }, [orders, realTxHashes, now, asset, displayUnit, rate]);

  return swapGhostTxs;
}
