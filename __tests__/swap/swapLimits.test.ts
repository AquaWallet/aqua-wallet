/**
 * Peg fee and limit math.
 *
 * The decomposition invariant (`serviceFee + networkFee + receiveAmount === sendAmount`) is the
 * load-bearing assertion: it is what makes the receive amount correct for a deposit fee that is
 * paid on top of the amount rather than out of it.
 */

import {
  calculatePegFees,
  calculateSwapLimits,
  feePercentFromPaidOutShare,
  getPegBitcoinFeeRate,
  resolvePegSettleAmount,
  resolvePegDepositAmount,
} from '../../src/services/swap/swapLimits';
import { SwapType } from '../../src/services/swap/types';
import { PEG_FEE_CONFIG } from '../../src/services/swap/sideswap/SideSwapConfig';
import { TransactionPriority } from '../../src/services/fee/types';
import type { ServerStatusResult } from '../../src/services/swap/sideswap/SideSwapTypes';

/** Mirrors a real `server_status` payload, including the fields we used to drop. */
const status = (over: Partial<ServerStatusResult> = {}): ServerStatusResult => ({
  elements_fee_rate: 0.1,
  min_peg_in_amount: 10000,
  min_peg_out_amount: 25000,
  server_fee_percent_peg_in: 0.1,
  server_fee_percent_peg_out: 0.1,
  ...over,
});

describe('calculatePegFees', () => {
  it('splits the send amount exactly — nothing is invented or lost', () => {
    // The peg address receives the full send amount (the deposit tx fee is paid on top), so
    // only the service cut and SideSwap's payout fee may come out of it.
    for (const sendAmount of [20000, 72515, 100000, 999999]) {
      for (const isPegIn of [true, false]) {
        const fees = calculatePegFees(sendAmount, isPegIn, status(), 2);
        expect(fees.serviceFee + fees.networkFee + fees.receiveAmount).toBe(sendAmount);
      }
    }
  });

  it('takes the flat fee off a peg-in before the percentage', () => {
    // Their documented formula: round((amount − PegInFixedFee) × (1 − PegInFeeRate)).
    expect(calculatePegFees(10011, true, status(), 2)).toEqual({
      serviceFee: 310,
      networkFee: 0,
      receiveAmount: 9701,
    });
    // A BTC rate change moves none of it — the peg-in payout is a Liquid transaction.
    expect(calculatePegFees(250000, true, status(), 50)).toEqual({
      serviceFee: 550,
      networkFee: 0,
      receiveAmount: 249450,
    });
  });

  it('prefers the published rate over the legacy percent, minding the units', () => {
    // PegOutFeeRate is 0.002 where server_fee_percent_peg_out would be 0.2 — reading one as the
    // other is a hundredfold error, so the two sources are kept apart deliberately.
    const dearer = status({ peg_out_fee_rate: 0.002, server_fee_percent_peg_out: 0.1 });
    expect(calculatePegFees(20000, false, dearer, 2).serviceFee).toBe(40);
    // Absent, the older percent still governs.
    expect(calculatePegFees(20000, false, status(), 2).serviceFee).toBe(20);
    // And it reaches the limits the same way.
    expect(
      calculateSwapLimits(SwapType.PEG_OUT, status({ peg_out_fee_rate: 0.002 })).minAmountWithFee,
    ).toBe(25051);
  });

  it('prefers the flat fee the server publishes over the fallback constant', () => {
    // The number changed under us once already: the old peg-in API withheld max(100, percent)
    // until the new one went live, so the published value has to win.
    const published = status({ peg_in_fixed_fee: 100 });
    expect(calculatePegFees(10011, true, published, 2).receiveAmount).toBe(9901);
    // Absent, the constant stands.
    expect(calculatePegFees(10011, true, status(), 2).receiveAmount).toBe(9701);
  });

  it('sizes the peg-out payout fee from the rate, after the percentage', () => {
    // round(20000 × 0.999) − ceil(141 × 2) = 19980 − 282.
    expect(calculatePegFees(20000, false, status(), 2)).toEqual({
      serviceFee: 20,
      networkFee: 282,
      settlementFeeRate: 2,
      receiveAmount: 19698,
    });
    expect(calculatePegFees(20000, false, status(), 20).networkFee).toBe(2820);
  });

  it('prefers the payout size and fee schedule the server publishes', () => {
    const published = status({
      peg_out_bitcoin_tx_vsize: 200,
      // With no order yet there is no `fee_rate` to read, so quote the dearest entry.
      bitcoin_fee_rates: [
        { blocks: 2, value: 3 },
        { blocks: 24, value: 1 },
      ],
    });
    const fees = calculatePegFees(20000, false, published, 2);
    expect(fees.settlementFeeRate).toBe(3);
    expect(fees.networkFee).toBe(600); // 200 vB from the server, not our 141 fallback
  });

  it('prefers the payout rate the server reports for the order over its own schedule', () => {
    // `peg_status.fee_rate` is their stated choice, so it outranks the dearest-entry guess.
    // Measured: reported 4, payout built at 4, 141 x 4 = 564 withheld exactly.
    const published = status({
      peg_out_bitcoin_tx_vsize: 141,
      bitcoin_fee_rates: [
        { blocks: 2, value: 4 },
        { blocks: 24, value: 1.015 },
      ],
    });
    const fees = calculatePegFees(500000, false, published, 4, 4);
    expect(fees.settlementFeeRate).toBe(4);
    expect(fees.networkFee).toBe(564);
    expect(fees.receiveAmount).toBe(498936);

    // Their cheapest tier, had we asked for it: same maths, far smaller withholding.
    expect(calculatePegFees(500000, false, published, 4, 1.015).networkFee).toBe(144);

    // Absent or unusable, the schedule guess stands.
    expect(calculatePegFees(500000, false, published, 4, null).settlementFeeRate).toBe(4);
    expect(calculatePegFees(500000, false, published, 4, 0).settlementFeeRate).toBe(4);
  });

  it('rounds the payout fee up, as SideSwap charges it', () => {
    // Measured: 26000 out at their 1.015 rate. 141 x 1.015 = 143.115, and 144 was withheld —
    // rounding to nearest would promise 25831 where 25830 arrives, over by a satoshi.
    const fees = calculatePegFees(
      26000,
      false,
      status({ peg_out_bitcoin_tx_vsize: 141 }),
      1,
      1.015,
    );
    expect(fees.networkFee).toBe(144);
    expect(fees.serviceFee).toBe(26);
    expect(fees.receiveAmount).toBe(25830);
  });

  it('falls back to the shared constants when the server publishes neither', () => {
    expect(calculatePegFees(20000, false, status(), undefined).networkFee).toBe(
      PEG_FEE_CONFIG.FALLBACK_PEG_OUT_TX_VSIZE * PEG_FEE_CONFIG.FALLBACK_BTC_FEE_RATE,
    );
  });

  it('falls back to the default service percent without server status', () => {
    expect(calculatePegFees(100000, true, null).serviceFee).toBe(400);
  });

  it('clamps rather than propagating NaN from a malformed amount or percent', () => {
    const fromNaNAmount = calculatePegFees(NaN, true, status());
    expect(fromNaNAmount.serviceFee).toBe(0);
    expect(fromNaNAmount.receiveAmount).toBe(0);

    // `Math.max(0, NaN)` is NaN, so an unguarded percent would reach the UI as a NaN payout.
    const fromNaNPercent = calculatePegFees(
      20000,
      true,
      status({ server_fee_percent_peg_in: NaN }),
    );
    expect(fromNaNPercent.serviceFee).toBe(320);
    expect(fromNaNPercent.receiveAmount).toBe(19680);
  });

  it('never reports a negative payout when the fees exceed the amount', () => {
    expect(calculatePegFees(100, true, status()).receiveAmount).toBe(0);
  });
});

describe('calculateSwapLimits', () => {
  it('grosses the server minimum up by the service fee', () => {
    // 10000 / 0.999 → the smallest amount that still clears the minimum after the cut.
    expect(calculateSwapLimits(SwapType.PEG_IN, status()).minAmountWithFee).toBe(10011);
    expect(calculateSwapLimits(SwapType.PEG_OUT, status()).minAmountWithFee).toBe(25026);
  });

  it('uses one formula for the defaults and the server path', () => {
    const defaults = calculateSwapLimits(SwapType.PEG_IN, null);
    const fromServer = calculateSwapLimits(
      SwapType.PEG_IN,
      status({ min_peg_in_amount: defaults.minAmount }),
    );
    expect(defaults.minAmountWithFee).toBe(fromServer.minAmountWithFee);
  });

  it('degrades to defaults per field instead of producing a NaN bound', () => {
    // A NaN minimum reads as "no minimum" in validateAmount, silently disabling the check.
    const missingMin = calculateSwapLimits(
      SwapType.PEG_IN,
      status({ min_peg_in_amount: undefined as unknown as number }),
    );
    expect(missingMin.minAmount).toBe(10000);
    expect(Number.isFinite(missingMin.minAmountWithFee)).toBe(true);

    // A bad percent must not discard a perfectly good server minimum.
    const badPercent = calculateSwapLimits(
      SwapType.PEG_IN,
      status({ min_peg_in_amount: 50000, server_fee_percent_peg_in: NaN }),
    );
    expect(badPercent.minAmount).toBe(50000);
    expect(badPercent.minAmountWithFee).toBe(50051);
  });

  it('ignores server status for non-peg swaps', () => {
    expect(calculateSwapLimits(SwapType.ATOMIC_SWAP, status()).minAmount).toBe(0);
  });
});

describe('getPegBitcoinFeeRate', () => {
  it('reads the priority tier — the one the deposit transaction is broadcast at', () => {
    expect(
      getPegBitcoinFeeRate({
        [TransactionPriority.ECONOMY]: 3,
        [TransactionPriority.STANDARD]: 3,
        [TransactionPriority.PRIORITY]: 7,
        minimum: 1,
      }),
    ).toBe(7);
  });

  it('falls back to the shared constant when rates are missing or unusable', () => {
    expect(getPegBitcoinFeeRate(null)).toBe(PEG_FEE_CONFIG.FALLBACK_BTC_FEE_RATE);
    expect(
      getPegBitcoinFeeRate({
        [TransactionPriority.ECONOMY]: 3,
        [TransactionPriority.STANDARD]: 3,
        [TransactionPriority.PRIORITY]: 0,
        minimum: 1,
      }),
    ).toBe(PEG_FEE_CONFIG.FALLBACK_BTC_FEE_RATE);
  });
});

describe('resolvePegSettleAmount', () => {
  // Measured on mainnet: 100000 deposited, server reported 99900, 99900 arrived.
  const detected = { amount: 100000, payout: 99900 };

  it('replaces the quote estimate with the payout SideSwap reports on peg-in', () => {
    expect(resolvePegSettleAmount(true, detected, '99600')).toBe('99900');
  });

  it('never takes the payout on peg-out — it omits their Bitcoin fee', () => {
    // 30000 in → payout 29970 → 29547 arrived; trusting it would over-promise by 423.
    expect(
      resolvePegSettleAmount(false, { amount: 30000, payout: 29970 }, '29547'),
    ).toBeUndefined();
  });

  it('falls back to the deposit only when nothing is stored — the direct peg-in case', () => {
    expect(resolvePegSettleAmount(true, { amount: 100000 }, undefined)).toBe('100000');
    expect(resolvePegSettleAmount(true, { amount: 100000 }, '99600')).toBeUndefined();
  });

  it('reports no change when the stored value already matches', () => {
    expect(resolvePegSettleAmount(true, detected, '99900')).toBeUndefined();
    expect(resolvePegSettleAmount(true, null, undefined)).toBeUndefined();
    expect(resolvePegSettleAmount(true, { amount: 0, payout: 0 }, undefined)).toBeUndefined();
  });
});

describe('resolvePegDepositAmount', () => {
  it('fills the deposit of a direct peg-in from the amount SideSwap detected', () => {
    expect(resolvePegDepositAmount({ amount: 100000 }, '0')).toBe('100000');
    expect(resolvePegDepositAmount(null, '0')).toBeUndefined();
  });

  it('never replaces a deposit the app sent itself', () => {
    expect(resolvePegDepositAmount({ amount: 99000 }, '100000')).toBeUndefined();
  });
});

describe('feePercentFromPaidOutShare', () => {
  it.each([
    { quote: 'a fixed quote result', share: parseFloat('0.989024000100907781'), percent: 1.0976 },
    { quote: 'a floating quote amountTo over amountFrom', share: 53.514432 / 54, percent: 0.8992 },
  ])('reads the cut from $quote', ({ share, percent }) => {
    expect(feePercentFromPaidOutShare(share)).toBeCloseTo(percent, 4);
  });

  it.each([NaN, Infinity, 0, -0.01, 1.2])('reports %p, which is no share, as unknown', share => {
    expect(feePercentFromPaidOutShare(share)).toBe(0);
  });
});
