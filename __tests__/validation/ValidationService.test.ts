/**
 * ValidationService.validateAmount — the discriminated-result contract and the
 * ordering/sentinel rules (empty → balance → min → max; strict comparisons).
 */

import { ValidationService } from '../../src/services/validation/ValidationService';

describe('ValidationService.validateAmount', () => {
  let service: ValidationService;

  beforeEach(() => {
    service = new ValidationService();
  });

  describe('empty (not ready)', () => {
    it('flags a zero amount as empty', () => {
      expect(service.validateAmount({ amount: 0, balance: 100 })).toEqual({
        ok: false,
        reason: 'empty',
      });
    });

    it('flags a negative amount as empty', () => {
      expect(service.validateAmount({ amount: -5, balance: 100 })).toEqual({
        ok: false,
        reason: 'empty',
      });
    });
  });

  describe('insufficient funds', () => {
    it('flags an amount above balance', () => {
      expect(service.validateAmount({ amount: 200, balance: 100 })).toEqual({
        ok: false,
        reason: 'insufficientFunds',
      });
    });

    it('ranks insufficientFunds above belowMinimum', () => {
      // amount exceeds balance AND is below min — balance check wins (checked first).
      expect(service.validateAmount({ amount: 200, balance: 100, min: 500 })).toEqual({
        ok: false,
        reason: 'insufficientFunds',
      });
    });

    it('flags any positive amount against a zero balance (empty wallet)', () => {
      // balance === 0 is a real path (empty wallet); 0 != null so the check still runs.
      expect(service.validateAmount({ amount: 1, balance: 0 })).toEqual({
        ok: false,
        reason: 'insufficientFunds',
      });
    });
  });

  describe('optional balance (receive flows)', () => {
    it('skips the balance check when balance is omitted', () => {
      expect(service.validateAmount({ amount: 50 })).toEqual({ ok: true });
    });

    it('still enforces minimum without a balance', () => {
      expect(service.validateAmount({ amount: 50, min: 100 })).toEqual({
        ok: false,
        reason: 'belowMinimum',
        limit: 100,
      });
    });

    it('still enforces maximum without a balance', () => {
      expect(service.validateAmount({ amount: 5000, max: 1000 })).toEqual({
        ok: false,
        reason: 'aboveMaximum',
        limit: 1000,
      });
    });
  });

  describe('minimum', () => {
    it('flags an amount below the minimum and returns the limit', () => {
      expect(service.validateAmount({ amount: 50, balance: 1000, min: 100 })).toEqual({
        ok: false,
        reason: 'belowMinimum',
        limit: 100,
      });
    });
  });

  describe('maximum', () => {
    it('flags an amount above the maximum and returns the limit', () => {
      expect(service.validateAmount({ amount: 5000, balance: 10000, max: 1000 })).toEqual({
        ok: false,
        reason: 'aboveMaximum',
        limit: 1000,
      });
    });
  });

  describe('no-bound sentinels', () => {
    it.each([undefined, null, 0])('treats min=%p as no minimum', min => {
      expect(service.validateAmount({ amount: 1, balance: 1000, min })).toEqual({ ok: true });
    });

    it.each([undefined, null, 0])('treats max=%p as no maximum', max => {
      expect(service.validateAmount({ amount: 999999, balance: 1000000, max })).toEqual({
        ok: true,
      });
    });
  });

  describe('boundaries (strict comparisons)', () => {
    it('accepts amount equal to the minimum', () => {
      expect(service.validateAmount({ amount: 100, balance: 1000, min: 100 })).toEqual({
        ok: true,
      });
    });

    it('accepts amount equal to the maximum', () => {
      expect(service.validateAmount({ amount: 1000, balance: 5000, max: 1000 })).toEqual({
        ok: true,
      });
    });

    it('accepts amount equal to the balance', () => {
      expect(service.validateAmount({ amount: 1000, balance: 1000 })).toEqual({ ok: true });
    });
  });

  describe('valid', () => {
    it('accepts an amount within balance and the min/max range', () => {
      expect(service.validateAmount({ amount: 500, balance: 1000, min: 100, max: 1000 })).toEqual({
        ok: true,
      });
    });
  });
});
