/** Kept out of useLiveTransaction so the receipt gate is unit-testable. */

import type { Transaction } from './types';

/** Amounts are assigned outright so live's global formatting can't win; the rest fall back
 *  to live. feeAmount stays grouped with the fee strings so the number can never describe a
 *  different fee than the one rendered beside it. */
function receiptDisplayFields(
  liveTransaction: Transaction,
  fallbackTransaction: Transaction,
): Pick<
  Transaction,
  | 'amountFormatted'
  | 'amountCompactFormatted'
  | 'displayUnit'
  | 'fiatAmount'
  | 'feeAmount'
  | 'isTaxiFee'
  | 'feeFormatted'
  | 'feeAmountFiat'
  | 'recipientGetsAmount'
  | 'recipientGetsFormatted'
  | 'recipientGetsTicker'
  | 'recipientGetsDisplayUnit'
> {
  // Keep all "Recipient gets" fields from the same source to avoid mixing units or values.
  const recipientGets = fallbackTransaction.recipientGetsFormatted
    ? fallbackTransaction
    : liveTransaction;

  return {
    amountFormatted: fallbackTransaction.amountFormatted,
    amountCompactFormatted: fallbackTransaction.amountCompactFormatted,
    displayUnit: fallbackTransaction.displayUnit ?? liveTransaction.displayUnit,
    fiatAmount: fallbackTransaction.fiatAmount ?? liveTransaction.fiatAmount,
    feeAmount: fallbackTransaction.feeAmount ?? liveTransaction.feeAmount,
    isTaxiFee:
      fallbackTransaction.feeAmount !== undefined
        ? fallbackTransaction.isTaxiFee
        : liveTransaction.isTaxiFee,
    feeFormatted: fallbackTransaction.feeFormatted ?? liveTransaction.feeFormatted,
    feeAmountFiat: fallbackTransaction.feeAmountFiat ?? liveTransaction.feeAmountFiat,
    recipientGetsAmount: recipientGets.recipientGetsAmount,
    recipientGetsFormatted: recipientGets.recipientGetsFormatted,
    recipientGetsTicker: recipientGets.recipientGetsTicker,
    recipientGetsDisplayUnit: recipientGets.recipientGetsDisplayUnit,
  };
}

/** Live is only the Liquid leg of the swap, so these can only come from the fallback. */
function crossChainFields(
  liveTransaction: Transaction,
  fallbackTransaction: Transaction,
): Pick<Transaction, 'asset' | 'receiveAddress'> {
  return {
    asset: fallbackTransaction.asset,
    receiveAddress: fallbackTransaction.receiveAddress ?? liveTransaction.receiveAddress,
  };
}

/** @param isReceipt - never inferred from the fallback: a list row can carry the same
 *  fields (e.g. `fiatRateSnapshot` from metadata) without being a receipt. */
export function mergeLiveTransaction(
  liveTransaction: Transaction,
  fallbackTransaction: Transaction,
  isCrossChain: boolean,
  isReceipt: boolean,
): Transaction {
  return {
    ...liveTransaction,
    ...(isCrossChain ? crossChainFields(liveTransaction, fallbackTransaction) : {}),
    ...(isReceipt ? receiptDisplayFields(liveTransaction, fallbackTransaction) : {}),
    // Outside the gate: Value at Time is historical everywhere, and a list row's own
    // metadata may still be loading. Last so no display field can clobber it.
    fiatRateSnapshot: liveTransaction.fiatRateSnapshot ?? fallbackTransaction.fiatRateSnapshot,
  };
}
