import { computeSendMaxAmount } from '../../src/screens/send/sendMax';

describe('computeSendMaxAmount', () => {
  it('subtracts the network fee from the balance', () => {
    expect(computeSendMaxAmount({ balance: 100_000, networkFee: 1_500, min: 546 })).toEqual({
      amount: 98_500,
      belowMin: false,
    });
  });

  it('never goes negative when the fee meets or exceeds the balance', () => {
    expect(computeSendMaxAmount({ balance: 1_000, networkFee: 1_000, min: 546 }).amount).toBe(0);
    expect(computeSendMaxAmount({ balance: 1_000, networkFee: 2_000, min: 546 }).amount).toBe(0);
  });

  it('flags belowMin when balance minus fee lands under the dust floor', () => {
    expect(computeSendMaxAmount({ balance: 800, networkFee: 300, min: 546 })).toEqual({
      amount: 500,
      belowMin: true,
    });
  });

  it('treats a null or non-positive min as "no minimum"', () => {
    expect(computeSendMaxAmount({ balance: 2_000, networkFee: 0, min: null })).toEqual({
      amount: 2_000,
      belowMin: false,
    });
    expect(computeSendMaxAmount({ balance: 2_000, networkFee: 0, min: 0 })).toEqual({
      amount: 2_000,
      belowMin: false,
    });
  });

  it("prefers GDK's resolved sweep amount over balance − fee (multi-subaccount wallets)", () => {
    // Aggregate balance 60k across two subaccounts, but the sweep only spends the
    // first one — GDK resolves the greedy output to 9k. The display must follow GDK.
    expect(
      computeSendMaxAmount({
        balance: 60_000,
        networkFee: 1_000,
        min: 546,
        resolvedAmount: 9_000,
      }),
    ).toEqual({ amount: 9_000, belowMin: false });
  });

  it('ignores a non-positive resolved amount and falls back to balance − fee', () => {
    expect(
      computeSendMaxAmount({
        balance: 60_000,
        networkFee: 1_000,
        min: 546,
        resolvedAmount: 0,
      }),
    ).toEqual({ amount: 59_000, belowMin: false });
  });
});
