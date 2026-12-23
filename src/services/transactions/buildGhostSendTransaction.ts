/**
 * Builds a UI `Transaction` for a ghost (pending) SEND shown before GDK indexes the tx.
 *
 * - Shared by useGhostSendTransactions (list rows), SendSuccessContent's "View Receipt"
 *   fallback, and RbfFeeInputScreen's replacement-tx preview
 * - Formatting mirrors mapTransaction (fee with ticker, fiat only for BTC-like) so the
 *   ghost row matches the real tx that replaces it
 */

import type { Asset } from '../wallet/types';
import { utilsService } from '../utils/UtilsService';
import { DisplayUnit } from '../utils/units';
import { CurrencyCode } from '../utils/types';
import type { ExchangeRateData } from '../price/exchangeTypes';
import { TransactionType, type Transaction, type FiatRateSnapshot } from './types';
import { formatFiatAtSnapshot, formatTransactionFee, formatTransactionFiat } from './displayUtils';

export interface BuildGhostSendParams {
  txHash: string;
  asset: Asset;
  // What arrives, fee-exclusive.
  recipientAmount: number;
  // What the transaction pays out, fee-exclusive. More than recipientAmount when a provider
  // takes a cut (the cross-chain deposit); defaults to it.
  sentAmount?: number;
  address?: string;
  timestamp: number;
  displayUnit: DisplayUnit;
  rate: ExchangeRateData | null;
  feeAmount?: number;
  isTaxiFee?: boolean;
  feeFormatted?: string;
  feeAmountFiat?: string;
  fiatRateSnapshot?: FiatRateSnapshot;
  /** The provider order behind the send, so the receipt can read its fees before GDK indexes it. */
  orderId?: string;
}

export function buildGhostSendTransaction(params: BuildGhostSendParams): Transaction {
  const {
    txHash,
    asset,
    recipientAmount,
    sentAmount = recipientAmount,
    address,
    timestamp,
    displayUnit,
    rate,
    feeAmount,
    isTaxiFee = false,
    feeFormatted: feeFormattedOverride,
    feeAmountFiat: feeAmountFiatOverride,
    fiatRateSnapshot,
    orderId,
  } = params;

  // Receipt has a snapshot → its currency; list ghost has none → live rate.
  const currency = fiatRateSnapshot?.currency ?? rate?.currency ?? CurrencyCode.USD;

  // What leaves the balance: the fee counts only when it is paid in the sent asset.
  const feeFromSentAsset = isTaxiFee || asset.isBtcLike();
  const outflow = feeFromSentAsset && feeAmount ? sentAmount + feeAmount : sentAmount;

  // A ghost SEND row is always an outflow — negate before formatting.
  const amountFormatted = utilsService.format.crypto(-outflow, asset, displayUnit, currency);
  const amountCompactFormatted = utilsService.format.crypto(
    -outflow,
    asset,
    displayUnit,
    currency,
    { compactStablecoin: true },
  );

  // Values the same outflow as amountFormatted. The receipt has no live rate, so it falls
  // back to the send-time snapshot; list rows keep the live rate.
  const fiatAmount = rate
    ? formatTransactionFiat(-outflow, asset, rate)
    : fiatRateSnapshot && formatFiatAtSnapshot(-outflow, asset, fiatRateSnapshot);
  const fiatAmountUnsigned = formatTransactionFiat(-outflow, asset, rate, { sign: 'never' });

  // Known for BTC/L-BTC, Lightning and Taxi receipts; other paths rely on live settle data.
  const hasRecipientGets = !!feeAmount && feeAmount > 0 && feeFromSentAsset;

  let feeFormatted = feeFormattedOverride;
  let feeAmountFiat = feeAmountFiatOverride;
  if (feeAmount && feeAmount > 0) {
    const computed = formatTransactionFee(feeAmount, asset, isTaxiFee, displayUnit, currency, {
      kind: 'live',
      rate,
    });
    feeFormatted = feeFormatted ?? computed.feeFormatted;
    feeAmountFiat = feeAmountFiat ?? computed.feeAmountFiat;
  }

  return {
    id: txHash,
    type: TransactionType.SEND,
    timestamp,
    amount: -outflow,
    amountFormatted,
    amountCompactFormatted,
    // Keeps the receipt unit ticker aligned with the pre-formatted amount.
    displayUnit,
    fiatAmount,
    fiatAmountUnsigned,
    isPending: true,
    asset,
    txHash,
    blockHeight: 0,
    confirmations: 0,
    receiveAddress: address,
    recipientGetsAmount: recipientAmount,
    ...(hasRecipientGets && {
      recipientGetsFormatted: utilsService.format.crypto(
        recipientAmount,
        asset,
        displayUnit,
        currency,
      ),
      recipientGetsTicker: utilsService.units.getAssetUnitLabel(asset, displayUnit),
      recipientGetsDisplayUnit: displayUnit,
    }),
    feeAmount,
    ...(isTaxiFee && { isTaxiFee }),
    feeFormatted,
    feeAmountFiat,
    ...(orderId && { orderId }),
    fiatRateSnapshot,
  };
}
