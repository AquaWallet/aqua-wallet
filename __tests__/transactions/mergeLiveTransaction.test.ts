/**
 * mergeLiveTransaction — the receipt gate is the caller's explicit isReceipt, never inferred
 * from the fallback's own fields. It gates display fields only: the historical snapshot is
 * inherited in every context, with the live one winning when both sides have it.
 */

jest.mock('../../src/services/gdk/NativeGdk', () => ({}));
jest.mock('../../src/services/price/ExchangeRateService', () => ({
  exchangeRateService: { satoshiToFiat: jest.fn() },
}));

import { mergeLiveTransaction } from '../../src/services/transactions/mergeLiveTransaction';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { TransactionType, type Transaction } from '../../src/services/transactions/types';
import { DisplayUnit } from '../../src/services/utils/units';
import { CurrencyCode } from '../../src/services/utils/types';

const lbtc = Asset.fromId(AssetId.LBTC);
const usdt = Asset.fromId(AssetId.USDT_LIQUID);
const eurSnapshot = { rate: 50000, currency: CurrencyCode.EUR };
const usdSnapshot = { rate: 60000, currency: CurrencyCode.USD };

const tx = (over: Partial<Transaction>): Transaction => ({
  id: 'tx1',
  type: TransactionType.SEND,
  timestamp: 0,
  amount: -960,
  amountFormatted: '0',
  amountCompactFormatted: '0',
  isPending: false,
  asset: lbtc,
  ...over,
});

/** Live row as the list/details hook produces it: global formatting, network truth. */
const liveRow = (over: Partial<Transaction> = {}): Transaction =>
  tx({
    txHash: 'LIVE',
    blockHeight: 100,
    confirmations: 6,
    isPending: false,
    amountFormatted: 'liveAmt',
    amountCompactFormatted: 'liveCompact',
    displayUnit: DisplayUnit.Sats,
    fiatAmount: '€2,00',
    feeFormatted: 'liveFee',
    feeAmountFiat: 'liveFeeFiat',
    feeAmount: 100,
    ...over,
  });

/** Receipt/ghost fallback: send-selected formatting, stale network fields. */
const sendRow = (over: Partial<Transaction> = {}): Transaction =>
  tx({
    txHash: 'STALE',
    blockHeight: 0,
    confirmations: 0,
    isPending: true,
    amountFormatted: 'sendAmt',
    amountCompactFormatted: 'sendCompact',
    displayUnit: DisplayUnit.BTC,
    fiatAmount: '€1,00',
    feeAmount: 55,
    feeFormatted: 'sendFee',
    feeAmountFiat: 'sendFeeFiat',
    fiatRateSnapshot: eurSnapshot,
    ...over,
  });

describe('mergeLiveTransaction', () => {
  it('list row (isReceipt=false) keeps every live display field but inherits the historical snapshot', () => {
    const live = liveRow({ fiatRateSnapshot: undefined });
    // A metadata-enriched list row looks exactly like a receipt on these fields.
    const fallback = sendRow();
    const merged = mergeLiveTransaction(live, fallback, false, false);

    expect(merged.amountFormatted).toBe('liveAmt');
    expect(merged.amountCompactFormatted).toBe('liveCompact');
    expect(merged.displayUnit).toBe(DisplayUnit.Sats);
    expect(merged.fiatAmount).toBe('€2,00');
    expect(merged.feeFormatted).toBe('liveFee');
    expect(merged.feeAmountFiat).toBe('liveFeeFiat');
    expect(merged.feeAmount).toBe(100);
    expect(merged.asset).toBe(lbtc);

    // The row's own metadata may still be loading; without this Value at Time renders the
    // current rate for a tick and then jumps to the historical one.
    expect(merged.fiatRateSnapshot).toEqual(eurSnapshot);
  });

  it('lets the live snapshot win over the fallback in both list and receipt context', () => {
    const live = liveRow({ fiatRateSnapshot: usdSnapshot });
    const fallback = sendRow(); // carries eurSnapshot

    expect(mergeLiveTransaction(live, fallback, false, false).fiatRateSnapshot).toEqual(usdSnapshot);
    expect(mergeLiveTransaction(live, fallback, false, true).fiatRateSnapshot).toEqual(usdSnapshot);
  });

  it('stays snapshot-free when neither side has one, and never mutates its inputs', () => {
    const live = liveRow({ fiatRateSnapshot: undefined });
    const fallback = sendRow({ fiatRateSnapshot: undefined });
    const merged = mergeLiveTransaction(live, fallback, false, false);

    expect(merged.fiatRateSnapshot).toBeUndefined();
    expect(merged.amountFormatted).toBe('liveAmt');

    expect(live).toEqual(liveRow({ fiatRateSnapshot: undefined }));
    expect(fallback).toEqual(sendRow({ fiatRateSnapshot: undefined }));
  });

  it('receipt (isReceipt=true) keeps send-selected display + fee formatting and the fallback snapshot, but live network fields', () => {
    const live = liveRow({ fiatRateSnapshot: undefined });
    const fallback = sendRow();
    const merged = mergeLiveTransaction(live, fallback, false, true);

    expect(merged.amountFormatted).toBe('sendAmt');
    expect(merged.amountCompactFormatted).toBe('sendCompact');
    expect(merged.displayUnit).toBe(DisplayUnit.BTC);
    expect(merged.fiatAmount).toBe('€1,00');
    // Whole fee triple from the fallback — the number must match the strings beside it.
    expect(merged.feeAmount).toBe(55);
    expect(merged.feeFormatted).toBe('sendFee');
    expect(merged.feeAmountFiat).toBe('sendFeeFiat');
    // Survives even though the live row has no snapshot of its own yet.
    expect(merged.fiatRateSnapshot).toEqual(eurSnapshot);

    expect(merged.txHash).toBe('LIVE');
    expect(merged.blockHeight).toBe(100);
    expect(merged.confirmations).toBe(6);
    expect(merged.isPending).toBe(false);

    // A receipt built with rate: null carries no fiat strings — they fall back to live
    // instead of blanking the header.
    const sparse = mergeLiveTransaction(
      live,
      sendRow({ fiatAmount: undefined, feeAmountFiat: undefined }),
      false,
      true,
    );
    expect(sparse.fiatAmount).toBe('€2,00');
    expect(sparse.feeAmountFiat).toBe('liveFeeFiat');
  });

  it('cross-chain receipt keeps the send-selected display after ghost → live, and lets the live snapshot win', () => {
    const live = liveRow({ asset: lbtc, fiatRateSnapshot: usdSnapshot });
    const fallback = sendRow({ asset: usdt, receiveAddress: '0xabc' });
    const merged = mergeLiveTransaction(live, fallback, true, true);

    // Display asset and address only exist on the fallback.
    expect(merged.asset).toBe(usdt);
    expect(merged.receiveAddress).toBe('0xabc');
    expect(merged.confirmations).toBe(6);

    expect(merged.amountFormatted).toBe('sendAmt');
    expect(merged.displayUnit).toBe(DisplayUnit.BTC);
    expect(merged.feeAmount).toBe(55);
    expect(merged.feeFormatted).toBe('sendFee');
    expect(merged.feeAmountFiat).toBe('sendFeeFiat');
    expect(merged.fiatRateSnapshot).toEqual(usdSnapshot);
  });

  it('cross-chain list keeps live display but still inherits the historical snapshot', () => {
    const live = liveRow({ asset: lbtc, fiatRateSnapshot: undefined });
    const fallback = sendRow({ asset: usdt, receiveAddress: '0xabc' });
    const merged = mergeLiveTransaction(live, fallback, true, false);

    // Only the display asset and address come from the fallback outside a receipt.
    expect(merged.asset).toBe(usdt);
    expect(merged.receiveAddress).toBe('0xabc');

    expect(merged.amountFormatted).toBe('liveAmt');
    expect(merged.amountCompactFormatted).toBe('liveCompact');
    expect(merged.displayUnit).toBe(DisplayUnit.Sats);
    expect(merged.fiatAmount).toBe('€2,00');
    // The fee triple stays whole: the fallback's 55 must not leak in beside live's strings.
    expect(merged.feeAmount).toBe(100);
    expect(merged.feeFormatted).toBe('liveFee');
    expect(merged.feeAmountFiat).toBe('liveFeeFiat');
    // Outside the isReceipt gate — Value at Time must not revert to the live rate.
    expect(merged.fiatRateSnapshot).toEqual(eurSnapshot);
  });

  it('receipt keeps its send-selected recipient-gets once the live tx replaces the ghost', () => {
    const live = liveRow({
      recipientGetsAmount: 546,
      recipientGetsFormatted: 'liveRecipient',
      recipientGetsTicker: 'Sats',
    });
    const fallback = sendRow({
      recipientGetsAmount: 546,
      recipientGetsFormatted: 'sendRecipient',
      recipientGetsTicker: 'BTC',
      recipientGetsDisplayUnit: DisplayUnit.BTC,
    });

    const receipt = mergeLiveTransaction(live, fallback, false, true);
    expect(receipt.recipientGetsFormatted).toBe('sendRecipient');
    expect(receipt.recipientGetsTicker).toBe('BTC');
    expect(receipt.recipientGetsDisplayUnit).toBe(DisplayUnit.BTC);

    // Details opened from the transaction list stay on the global unit.
    const listRow = mergeLiveTransaction(live, fallback, false, false);
    expect(listRow.recipientGetsFormatted).toBe('liveRecipient');
    expect(listRow.recipientGetsTicker).toBe('Sats');
    expect(listRow.recipientGetsDisplayUnit).toBeUndefined();
  });

  it('a receipt without its own recipient-gets takes the live one whole', () => {
    // Use the live SwapOrder value for both amount and formatting to avoid mixing sources.
    const live = liveRow({
      recipientGetsAmount: 980,
      recipientGetsFormatted: 'liveSettleEstimate',
      recipientGetsTicker: 'Sats',
    });
    const fallback = sendRow({
      recipientGetsAmount: 1_000,
      recipientGetsDisplayUnit: DisplayUnit.BTC,
    });
    const merged = mergeLiveTransaction(live, fallback, false, true);

    expect(merged.recipientGetsFormatted).toBe('liveSettleEstimate');
    expect(merged.recipientGetsAmount).toBe(980);
    expect(merged.recipientGetsDisplayUnit).toBeUndefined();
    expect(merged.displayUnit).toBe(DisplayUnit.BTC);
  });

  it('a receipt without its own fee data keeps the live fee rather than blanking it', () => {
    const live = liveRow();
    const fallback = sendRow({
      feeAmount: undefined,
      feeFormatted: undefined,
      feeAmountFiat: undefined,
    });
    const merged = mergeLiveTransaction(live, fallback, false, true);

    expect(merged.feeAmount).toBe(100);
    expect(merged.feeFormatted).toBe('liveFee');
    expect(merged.feeAmountFiat).toBe('liveFeeFiat');
  });
});
