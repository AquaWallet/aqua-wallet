import {
  deriveLnSwapFees,
  computeLnSwapAmounts,
  lnReceiveAmount,
  getLnSwapKind,
  canWriteOffUnknownSwap,
  availabilityFromProbe,
  availabilityTtlMs,
  LnSwapKind,
  LnSwapStatus,
  LnSwapStatusHelper,
  LN_SWAP_FEE_CONSTANTS,
} from '../../src/services/swap/lightning/LnSwapTypes';
import { AssetId } from '../../src/services/wallet/types';
import { SwapOrderStatus } from '../../src/services/swap/types';

describe('deriveLnSwapFees', () => {
  it('converts the API percentage to a fraction and picks the direction-correct miner fee', () => {
    const fees = { percentage: 0.1, minerFees: { claim: 25, lockup: 30 } };
    expect(deriveLnSwapFees(fees, LnSwapKind.SUBMARINE)).toEqual({
      percentageFee: 0.001,
      minerFee: 30,
    });
    expect(deriveLnSwapFees(fees, LnSwapKind.REVERSE)).toEqual({
      percentageFee: 0.001,
      minerFee: 30 + LN_SWAP_FEE_CONSTANTS.LIQUID_CLAIM_MINER_FEE_SATS,
    });
  });

  it('accepts a flat miner fee and falls back to the constants when the API omits values', () => {
    expect(deriveLnSwapFees({ percentage: 0.5, minerFees: 30 }, LnSwapKind.SUBMARINE)).toEqual({
      percentageFee: 0.005,
      minerFee: 30,
    });
    expect(deriveLnSwapFees(undefined, LnSwapKind.REVERSE)).toEqual({
      percentageFee: LN_SWAP_FEE_CONSTANTS.REVERSE_PERCENT_FEE,
      minerFee:
        LN_SWAP_FEE_CONSTANTS.LIQUID_LOCKUP_MINER_FEE_SATS +
        LN_SWAP_FEE_CONSTANTS.LIQUID_CLAIM_MINER_FEE_SATS,
    });
  });

  it.each<[string, unknown, unknown]>([
    ['a string', '0.5', '30'],
    ['Infinity', Infinity, Infinity],
    ['a negative number', -0.1, -30],
    ['NaN', NaN, { lockup: NaN, claim: NaN }],
    ['a percentage of 100 or more', 100, -30],
  ])('reads %s from the provider as absent', (_, percentage, minerFees) => {
    const fees = { percentage, minerFees } as unknown as Parameters<typeof deriveLnSwapFees>[0];
    expect(deriveLnSwapFees(fees, LnSwapKind.SUBMARINE)).toEqual({
      percentageFee: LN_SWAP_FEE_CONSTANTS.SUBMARINE_PERCENT_FEE,
      minerFee: LN_SWAP_FEE_CONSTANTS.LIQUID_LOCKUP_MINER_FEE_SATS,
    });
  });
});

describe('computeLnSwapAmounts', () => {
  it.each([
    {
      kind: LnSwapKind.SUBMARINE,
      amount: 1000,
      percentageFee: 0.0025,
      minerFee: 21,
      serviceFee: 3,
      receiveAmount: 1000,
    },
    {
      kind: LnSwapKind.SUBMARINE,
      amount: 123456,
      percentageFee: 0.001,
      minerFee: 30,
      serviceFee: 124,
      receiveAmount: 123456,
    },
    {
      kind: LnSwapKind.REVERSE,
      amount: 123456,
      percentageFee: 0.001,
      minerFee: 30,
      serviceFee: 124,
      receiveAmount: 123302,
    },
    {
      kind: LnSwapKind.SUBMARINE,
      amount: 1000,
      percentageFee: 0.002,
      minerFee: 21,
      serviceFee: 2,
      receiveAmount: 1000,
    },
    {
      kind: LnSwapKind.SUBMARINE,
      amount: 1000,
      percentageFee: 0,
      minerFee: 21,
      serviceFee: 0,
      receiveAmount: 1000,
    },
    {
      kind: LnSwapKind.REVERSE,
      amount: 10,
      percentageFee: 0.001,
      minerFee: 30,
      serviceFee: 1,
      receiveAmount: 0,
    },
  ])(
    'rounds provider fees up for $kind, amount $amount at rate $percentageFee',
    ({ kind, amount, percentageFee, minerFee, serviceFee, receiveAmount }) => {
      expect(computeLnSwapAmounts(amount, { percentageFee, minerFee }, kind)).toEqual({
        serviceFee,
        networkFee: minerFee,
        receiveAmount,
      });
    },
  );
});

describe('lnReceiveAmount', () => {
  it('leaves the promised lockup less our claim fee, never below zero', () => {
    const claimFee = LN_SWAP_FEE_CONSTANTS.LIQUID_CLAIM_MINER_FEE_SATS;
    expect(lnReceiveAmount(967)).toBe(967 - claimFee);
    expect(lnReceiveAmount(claimFee - 1)).toBe(0);
  });
});

describe('getLnSwapKind', () => {
  it('reads the kind from the persisted from_asset, not from the deposit address shape', () => {
    expect(getLnSwapKind({ fromAsset: AssetId.LIGHTNING })).toBe(LnSwapKind.REVERSE);
    expect(getLnSwapKind({ fromAsset: AssetId.LBTC })).toBe(LnSwapKind.SUBMARINE);
  });
});

describe('canWriteOffUnknownSwap', () => {
  const submarine = (over: Partial<Parameters<typeof canWriteOffUnknownSwap>[0]> = {}) => ({
    fromAsset: AssetId.LBTC,
    status: SwapOrderStatus.PROCESSING,
    ...over,
  });
  const reverse = (status: SwapOrderStatus) => ({ fromAsset: AssetId.LIGHTNING, status });

  it('refuses to write off a submarine swap whose lockup is broadcast and unrefunded', () => {
    // A provider rotation answers 404 for swaps it never served. Money is in
    // the HTLC, and going terminal here stops the only paths that recover it.
    expect(canWriteOffUnknownSwap(submarine({ onchainTxHash: 'abc' }))).toBe(false);
  });

  it('writes off a submarine swap that never locked anything up', () => {
    expect(canWriteOffUnknownSwap(submarine())).toBe(true);
  });

  it('writes off a submarine swap whose lockup was already refunded', () => {
    expect(canWriteOffUnknownSwap(submarine({ onchainTxHash: 'abc', refundTxHash: 'def' }))).toBe(
      true,
    );
  });

  it('refuses to write off a reverse swap whose invoice was paid', () => {
    // Reverse swaps never carry onchainTxHash; the payer's money is in flight from PROCESSING on.
    expect(canWriteOffUnknownSwap(reverse(SwapOrderStatus.PROCESSING))).toBe(false);
    expect(canWriteOffUnknownSwap(reverse(SwapOrderStatus.EXCHANGING))).toBe(false);
  });

  it('writes off a reverse swap nobody has paid yet', () => {
    expect(canWriteOffUnknownSwap(reverse(SwapOrderStatus.WAITING))).toBe(true);
  });

  it('writes off an order that is not in the database at all', () => {
    expect(canWriteOffUnknownSwap(null)).toBe(true);
  });
});

describe('availabilityFromProbe', () => {
  it('a served direction is allowed', () => {
    expect(availabilityFromProbe({ outcome: 'served' })).toBe('allowed');
  });

  it('an unconfigured direction is blocked, not unknown', () => {
    // Nothing configured is the provider declining to serve it, not us
    // failing to ask - and `unknown` is reserved for the latter.
    expect(availabilityFromProbe({ outcome: 'unconfigured' })).toBe('blocked');
  });

  it('a host that answers without offering the pair is blocked', () => {
    expect(availabilityFromProbe({ outcome: 'refused' })).toBe('blocked');
  });

  it('unreachable while online is blocked - that is what a placeholder host looks like', () => {
    expect(availabilityFromProbe({ outcome: 'unreachable', deviceOnline: true })).toBe('blocked');
  });

  it('unreachable while offline is unknown - we could not ask', () => {
    expect(availabilityFromProbe({ outcome: 'unreachable', deviceOnline: false })).toBe('unknown');
  });

  it('a config that never arrived is unknown, online or not', () => {
    expect(availabilityFromProbe({ outcome: 'noConfig' })).toBe('unknown');
  });
});

describe('availabilityTtlMs', () => {
  it('lets an answered verdict stand for minutes', () => {
    expect(availabilityTtlMs({ outcome: 'served' }, 'allowed')).toBe(5 * 60 * 1000);
    expect(availabilityTtlMs({ outcome: 'refused' }, 'blocked')).toBe(5 * 60 * 1000);
    expect(availabilityTtlMs({ outcome: 'unconfigured' }, 'blocked')).toBe(5 * 60 * 1000);
  });

  it('asks again soon after a host or a config that did not answer', () => {
    expect(availabilityTtlMs({ outcome: 'unreachable', deviceOnline: true }, 'blocked')).toBe(
      15_000,
    );
    expect(availabilityTtlMs({ outcome: 'unreachable', deviceOnline: false }, 'unknown')).toBe(
      15_000,
    );
    expect(availabilityTtlMs({ outcome: 'noConfig' }, 'unknown')).toBe(15_000);
  });
});

describe('LnSwapStatusHelper', () => {
  const { needsClaim, needsRefund, isSuccess, isFinal } = LnSwapStatusHelper;

  type Decision = 'claim' | 'refund' | 'success' | 'final';

  const EXPECTED: Record<LnSwapStatus, Decision[]> = {
    [LnSwapStatus.CREATED]: [],
    [LnSwapStatus.INVOICE_SET]: [],
    [LnSwapStatus.INVOICE_PENDING]: [],
    [LnSwapStatus.INVOICE_PAID]: [],
    [LnSwapStatus.INVOICE_SETTLED]: ['success', 'final'],
    [LnSwapStatus.INVOICE_FAILED]: ['refund', 'final'],
    [LnSwapStatus.INVOICE_EXPIRED]: ['refund', 'final'],
    [LnSwapStatus.TX_MEMPOOL]: ['claim'],
    [LnSwapStatus.TX_CONFIRMED]: ['claim'],
    [LnSwapStatus.TX_CLAIM_PENDING]: ['claim'],
    [LnSwapStatus.TX_CLAIMED]: ['success', 'final'],
    [LnSwapStatus.TX_LOCKUP_FAILED]: ['refund', 'final'],
    [LnSwapStatus.TX_REFUNDED]: ['final'],
    [LnSwapStatus.TX_FAILED]: ['final'],
    [LnSwapStatus.SWAP_EXPIRED]: ['refund', 'final'],
    [LnSwapStatus.SWAP_REFUNDED]: ['final'],
    [LnSwapStatus.SUBMARINE_BROADCASTED]: [],
  };

  const decisionsFor = (status: LnSwapStatus): Decision[] => {
    const decisions: Decision[] = [];
    if (needsClaim(status)) decisions.push('claim');
    if (needsRefund(status)) decisions.push('refund');
    if (isSuccess(status)) decisions.push('success');
    if (isFinal(status)) decisions.push('final');
    return decisions;
  };

  it('classifies every provider status for the claim, refund and stop-polling decisions', () => {
    const actual = Object.fromEntries(
      Object.values(LnSwapStatus).map(status => [status, decisionsFor(status)]),
    );
    expect(actual).toEqual(EXPECTED);
  });

  it.each<[string, (status: LnSwapStatus) => boolean]>([
    [
      'treats every refund status as final, so polling stops once the refund lands',
      status => !needsRefund(status) || isFinal(status),
    ],
    ['treats every success as final', status => !isSuccess(status) || isFinal(status)],
    [
      'never claims or refunds a swap the provider reports as settled',
      status => !isSuccess(status) || (!needsClaim(status) && !needsRefund(status)),
    ],
  ])('%s', (_rule, holds) => {
    expect(Object.values(LnSwapStatus).filter(status => !holds(status))).toEqual([]);
  });
});
