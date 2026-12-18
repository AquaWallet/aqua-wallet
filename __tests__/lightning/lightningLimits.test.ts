/**
 * Lightning send/receive-limits Tests
 *
 * Pure functions in lightningLimits.ts:
 * - getLightningSendLimits (Boltz ∩ LNURL ∩ LIGHTNING_APP_MAX_SATS; minimalBatched ?? minimal floor)
 * - checkLightningSendAmount (noAmount / belowMin / aboveMax / ok)
 * - getLightningReceiveLimits (Boltz ∩ LIGHTNING_APP_MAX_SATS)
 * - checkLightningReceiveAmount (noAmount / belowMin / aboveMax / ok)
 * - getLnurlWithdrawLimits (receive limits ∩ voucher range, incl. the empty intersection)
 */

import {
  LIGHTNING_APP_MAX_SATS,
  getLightningSendLimits,
  getLightningReceiveLimits,
  getLnurlWithdrawLimits,
  checkLightningSendAmount,
  checkLightningReceiveAmount,
} from '../../src/services/lightning/lightningLimits';
import type { LnSwapLimits } from '../../src/services/swap/lightning';
import type { LnurlPayParams, LnurlWithdrawParams } from '../../src/services/address/types';

const limits = (over: Partial<LnSwapLimits> = {}): LnSwapLimits => ({
  minimal: 1000,
  maximal: 25_000_000,
  ...over,
});

const lnurl = (minSats: number, maxSats: number): LnurlPayParams => ({
  tag: 'payRequest',
  callback: 'https://example.com/cb',
  minSendable: minSats * 1000,
  maxSendable: maxSats * 1000,
  metadata: null,
  minSendableSats: minSats,
  maxSendableSats: maxSats,
  isFixedAmount: minSats === maxSats,
  commentAllowed: 0,
});

const withdrawParams = (minSats: number, maxSats: number): LnurlWithdrawParams => ({
  tag: 'withdrawRequest',
  callback: 'https://example.com/cb',
  k1: 'token',
  minWithdrawable: minSats * 1000,
  maxWithdrawable: maxSats * 1000,
  defaultDescription: null,
  minWithdrawableSats: minSats,
  maxWithdrawableSats: maxSats,
  isFixedAmount: minSats === maxSats,
});

// ============================================================================
// getLightningSendLimits
// ============================================================================

describe('getLightningSendLimits', () => {
  it('uses minimalBatched as the floor when present', () => {
    expect(getLightningSendLimits(limits({ minimalBatched: 100 }))).toEqual({
      minSats: 100,
      maxSats: LIGHTNING_APP_MAX_SATS,
    });
  });

  it('falls back to minimal when minimalBatched is absent (Flutter behavior)', () => {
    expect(getLightningSendLimits(limits())).toEqual({
      minSats: 1000,
      maxSats: LIGHTNING_APP_MAX_SATS,
    });
  });

  it('intersects with the LNURL sendable range', () => {
    // Boltz [100, 25M] ∩ LNURL [2000, 10000] = [2000, 10000]
    expect(getLightningSendLimits(limits({ minimalBatched: 100 }), lnurl(2000, 10000))).toEqual({
      minSats: 2000,
      maxSats: 10000,
    });
  });

  it('keeps the higher min and lower max of the intersection', () => {
    // Boltz [1000, 25M] ∩ LNURL [500, 50M] = [1000, 25M], capped at the app ceiling
    expect(getLightningSendLimits(limits(), lnurl(500, 50_000_000))).toEqual({
      minSats: 1000,
      maxSats: LIGHTNING_APP_MAX_SATS,
    });
  });

  it('caps the max at LIGHTNING_APP_MAX_SATS even when Boltz reports a higher live max', () => {
    expect(getLightningSendLimits(limits({ maximal: 25_000_000 }))).toEqual({
      minSats: 1000,
      maxSats: LIGHTNING_APP_MAX_SATS,
    });
  });

  it('does not raise a lower Boltz/LNURL max up to the app ceiling', () => {
    expect(getLightningSendLimits(limits({ maximal: 5_000_000 }))).toEqual({
      minSats: 1000,
      maxSats: 5_000_000,
    });
  });
});

// ============================================================================
// checkLightningSendAmount
// ============================================================================

describe('checkLightningSendAmount', () => {
  it('rejects an absent amount as noAmount', () => {
    expect(checkLightningSendAmount(undefined, limits({ minimalBatched: 100 }))).toMatchObject({
      ok: false,
      reason: 'noAmount',
    });
  });

  it('rejects a zero amount as noAmount', () => {
    expect(checkLightningSendAmount(0, limits())).toMatchObject({
      ok: false,
      reason: 'noAmount',
    });
  });

  it('rejects an amount below the batched floor', () => {
    const result = checkLightningSendAmount(50, limits({ minimalBatched: 100 }));
    expect(result).toMatchObject({ ok: false, reason: 'belowMin' });
    expect(result.limits).toEqual({ minSats: 100, maxSats: LIGHTNING_APP_MAX_SATS });
  });

  it('ACCEPTS a batched-range amount our app can actually pay', () => {
    // 300 sats is in [minimalBatched=100, minimal=1000) — must NOT be rejected.
    expect(checkLightningSendAmount(300, limits({ minimalBatched: 100 }))).toEqual({
      ok: true,
      limits: { minSats: 100, maxSats: LIGHTNING_APP_MAX_SATS },
    });
  });

  it('rejects a batched-range amount when the API omits minimalBatched (Flutter floor)', () => {
    expect(checkLightningSendAmount(300, limits())).toMatchObject({
      ok: false,
      reason: 'belowMin',
    });
  });

  it('rejects an amount above the maximum', () => {
    expect(checkLightningSendAmount(30_000_000, limits())).toMatchObject({
      ok: false,
      reason: 'aboveMax',
    });
  });

  it('accepts an in-range amount', () => {
    expect(checkLightningSendAmount(50_000, limits()).ok).toBe(true);
  });

  it('rejects an amount above the fixed app ceiling even when Boltz would allow it', () => {
    // Boltz max is 25M (0.25 BTC); the app ceiling is 10M (0.1 BTC).
    const result = checkLightningSendAmount(LIGHTNING_APP_MAX_SATS + 1, limits());
    expect(result).toMatchObject({ ok: false, reason: 'aboveMax' });
    expect(result.limits.maxSats).toBe(LIGHTNING_APP_MAX_SATS);
  });

  it('accepts an amount exactly at the fixed app ceiling', () => {
    expect(checkLightningSendAmount(LIGHTNING_APP_MAX_SATS, limits()).ok).toBe(true);
  });

  it('applies the LNURL intersection floor', () => {
    // Boltz min 100, LNURL min 2000 → 1500 is below the effective 2000 floor.
    const result = checkLightningSendAmount(
      1500,
      limits({ minimalBatched: 100 }),
      lnurl(2000, 10000),
    );
    expect(result).toMatchObject({ ok: false, reason: 'belowMin' });
    expect(result.limits.minSats).toBe(2000);
  });

  it('applies the LNURL intersection ceiling', () => {
    const result = checkLightningSendAmount(20_000, limits(), lnurl(2000, 10000));
    expect(result).toMatchObject({ ok: false, reason: 'aboveMax' });
    expect(result.limits.maxSats).toBe(10000);
  });
});

// ============================================================================
// getLightningReceiveLimits
// ============================================================================

describe('getLightningReceiveLimits', () => {
  it('uses minimal as the floor (no batching for receive)', () => {
    expect(getLightningReceiveLimits(limits())).toEqual({
      minSats: 1000,
      maxSats: LIGHTNING_APP_MAX_SATS,
    });
  });

  it('caps the max at LIGHTNING_APP_MAX_SATS even when Boltz reports a higher live max', () => {
    expect(getLightningReceiveLimits(limits({ maximal: 25_000_000 }))).toEqual({
      minSats: 1000,
      maxSats: LIGHTNING_APP_MAX_SATS,
    });
  });

  it('does not raise a lower Boltz max up to the app ceiling', () => {
    expect(getLightningReceiveLimits(limits({ maximal: 5_000_000 }))).toEqual({
      minSats: 1000,
      maxSats: 5_000_000,
    });
  });
});

// ============================================================================
// checkLightningReceiveAmount
// ============================================================================

describe('checkLightningReceiveAmount', () => {
  it('rejects an absent amount as noAmount', () => {
    expect(checkLightningReceiveAmount(undefined, limits())).toMatchObject({
      ok: false,
      reason: 'noAmount',
    });
  });

  it('rejects an amount below the minimum', () => {
    expect(checkLightningReceiveAmount(500, limits())).toMatchObject({
      ok: false,
      reason: 'belowMin',
    });
  });

  it('accepts an in-range amount', () => {
    expect(checkLightningReceiveAmount(50_000, limits()).ok).toBe(true);
  });

  it('rejects an amount above the fixed app ceiling even when Boltz would allow it', () => {
    const result = checkLightningReceiveAmount(LIGHTNING_APP_MAX_SATS + 1, limits());
    expect(result).toMatchObject({ ok: false, reason: 'aboveMax' });
    expect(result.limits.maxSats).toBe(LIGHTNING_APP_MAX_SATS);
  });

  it('accepts an amount exactly at the fixed app ceiling', () => {
    expect(checkLightningReceiveAmount(LIGHTNING_APP_MAX_SATS, limits()).ok).toBe(true);
  });
});

// ============================================================================
// getLnurlWithdrawLimits
// ============================================================================

describe('getLnurlWithdrawLimits', () => {
  it('intersects the voucher range with the reverse-swap limits', () => {
    expect(getLnurlWithdrawLimits(limits(), withdrawParams(500, 50_000))).toEqual({
      minSats: 1000,
      maxSats: 50_000,
    });
  });

  it('uses the plain minimum, not the batched one — batching is a submarine-swap concept', () => {
    expect(
      getLnurlWithdrawLimits(limits({ minimalBatched: 100 }), withdrawParams(50, 50_000)).minSats,
    ).toBe(1000);
  });

  it('reports an empty intersection as min above max, which is what blocks the redeem', () => {
    const result = getLnurlWithdrawLimits(limits(), withdrawParams(100, 500));
    expect(result.minSats).toBeGreaterThan(result.maxSats);
  });

  it('leaves a fixed voucher inside the swap range exactly redeemable', () => {
    expect(getLnurlWithdrawLimits(limits(), withdrawParams(33_000, 33_000))).toEqual({
      minSats: 33_000,
      maxSats: 33_000,
    });
  });

  it('caps a generous voucher at the app ceiling', () => {
    expect(
      getLnurlWithdrawLimits(limits(), withdrawParams(1000, LIGHTNING_APP_MAX_SATS * 2)).maxSats,
    ).toBe(LIGHTNING_APP_MAX_SATS);
  });

  it('reports a fixed voucher above the app ceiling as an empty intersection', () => {
    const above = LIGHTNING_APP_MAX_SATS + 1;
    const result = getLnurlWithdrawLimits(limits(), withdrawParams(above, above));
    expect(result.minSats).toBeGreaterThan(result.maxSats);
  });
});
