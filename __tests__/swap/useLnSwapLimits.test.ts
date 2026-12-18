/**
 * Each Lightning direction has its own host; a screen asks for the one it uses.
 */

jest.mock('react-i18next', () => ({
  ...jest.requireActual('react-i18next'),
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('../../src/services/utils/useUtils', () => ({
  useUtils: () => ({ format: { crypto: (amount: number) => `${amount} sats` } }),
}));
const mockGetPairInfo = jest.fn();
jest.mock('../../src/services/swap/lightning/LnSwapClient', () => ({
  getLnSwapClient: (kind: string) => ({
    getPairInfo: (options: unknown) => mockGetPairInfo(kind, options),
  }),
}));

import { act, renderHook, waitFor } from '@testing-library/react-native';
import {
  useLnSendLimits,
  useLnReceiveLimits,
  pairToLimits,
} from '../../src/services/swap/lightning/useLnSwapLimits';
import { LnSwapKind, LN_SWAP_FEE_CONSTANTS } from '../../src/services/swap/lightning/LnSwapTypes';
import { LN_SWAP_LIMITS } from '../../src/services/swap/lightning/LnSwapConfig';

const PAIR = {
  hash: 'h',
  rate: 1,
  limits: { minimal: 2000, maximal: 5_000_000, maximalZeroConf: 0 },
  fees: { percentage: 0.5, minerFees: { claim: 20, lockup: 40 } },
};

beforeEach(() => {
  mockGetPairInfo.mockReset();
});

describe('useLnSendLimits', () => {
  it('asks the submarine host only and applies its limits and fees', async () => {
    mockGetPairInfo.mockResolvedValue(PAIR);

    const { result } = await renderHook(() => useLnSendLimits());
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(mockGetPairInfo.mock.calls).toEqual([[LnSwapKind.SUBMARINE, { fresh: false }]]);
    expect(result.current.limits).toEqual({ minimal: 2000, maximal: 5_000_000 });
    expect(result.current.fees).toEqual({ percentageFee: 0.005, minerFee: 40 });
    expect(result.current.getLightningSendLimits()).toEqual({ minSats: 2000, maxSats: 5_000_000 });
    expect(result.current.isLive).toBe(true);
  });

  it('keeps the compiled-in defaults when the host cannot be asked', async () => {
    mockGetPairInfo.mockRejectedValue(new Error('No Lightning swap host configured'));

    const { result } = await renderHook(() => useLnSendLimits());
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.limits).toEqual(LN_SWAP_LIMITS.submarine);
    expect(result.current.fees.percentageFee).toBe(LN_SWAP_FEE_CONSTANTS.SUBMARINE_PERCENT_FEE);
    expect(result.current.isLive).toBe(false);
  });

  it('refreshes past the pair cache, so a changed fee reaches the retry', async () => {
    mockGetPairInfo.mockResolvedValue(PAIR);
    const { result } = await renderHook(() => useLnSendLimits());
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(() => result.current.refresh());

    expect(mockGetPairInfo).toHaveBeenLastCalledWith(LnSwapKind.SUBMARINE, { fresh: true });
  });

  it('asks no host while disabled, and asks once enabled', async () => {
    mockGetPairInfo.mockResolvedValue(PAIR);

    const { result, rerender } = await renderHook(
      ({ enabled }: { enabled: boolean }) => useLnSendLimits(enabled),
      { initialProps: { enabled: false } },
    );

    expect(mockGetPairInfo).not.toHaveBeenCalled();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.limits).toEqual(LN_SWAP_LIMITS.submarine);

    await rerender({ enabled: true });
    await waitFor(() => expect(result.current.limits.minimal).toBe(2000));
    expect(mockGetPairInfo.mock.calls).toEqual([[LnSwapKind.SUBMARINE, { fresh: false }]]);
  });

  it('validates a send amount against the live range', async () => {
    mockGetPairInfo.mockResolvedValue(PAIR);
    const { result } = await renderHook(() => useLnSendLimits());
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const asset = {} as never;
    expect(result.current.validateLightningSendAmount(1999, asset)).toEqual({
      isValid: false,
      error: 'sendLightningBelowMinAmountError',
    });
    expect(result.current.validateLightningSendAmount(2000, asset)).toEqual({ isValid: true });
  });
});

describe('useLnReceiveLimits', () => {
  it('asks the reverse host only', async () => {
    mockGetPairInfo.mockResolvedValue(PAIR);

    const { result } = await renderHook(() => useLnReceiveLimits());
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(mockGetPairInfo.mock.calls).toEqual([[LnSwapKind.REVERSE, { fresh: false }]]);
    expect(result.current.fees).toEqual({
      percentageFee: 0.005,
      minerFee: 40 + LN_SWAP_FEE_CONSTANTS.LIQUID_CLAIM_MINER_FEE_SATS,
    });
    expect(result.current.getLightningReceiveLimits()).toEqual({
      minSats: 2000,
      maxSats: 5_000_000,
    });
  });
});

describe('pairToLimits', () => {
  it('reads a pair without limits as no pair at all', () => {
    const malformed = { ...PAIR, limits: undefined } as unknown as typeof PAIR;
    expect(pairToLimits(malformed, LnSwapKind.REVERSE)).toEqual(
      pairToLimits(null, LnSwapKind.REVERSE),
    );
  });

  it('maps what the provider actually serves, whose miner fee is one number', () => {
    // Body of GET https://indra.aquabtc.com/v2/swap/submarine as served on
    // 2026-09-18, at pairs['L-BTC']['BTC']. `minerFees` is a flat number here,
    // not the {claim, lockup} pair the reverse direction documents.
    const served = {
      hash: 'b6adc03f5453a8430dc9d5dab9f7be5bd9f5a417192d3fc814d1a76bd3109f1a',
      rate: 1.0,
      limits: { maximal: 100_000, minimal: 1000, maximalZeroConf: 0, minimalBatched: 1000 },
      fees: { percentage: 0.1, minerFees: 21 },
    };

    expect(pairToLimits(served, LnSwapKind.SUBMARINE)).toEqual({
      limits: { minimal: 1000, maximal: 100_000, minimalBatched: 1000 },
      fees: { percentageFee: 0.001, minerFee: 21 },
      isLive: true,
    });
  });
});
