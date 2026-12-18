import { toPriceRange, validateGiftCardAmount } from '../../src/services/giftCards/giftCardAmounts';
import type {
  GiftCardAmountRange,
  GiftCardAmounts,
  GiftCardProduct,
} from '../../src/services/giftCards/types';

const withAmounts = (amounts: GiftCardAmounts): GiftCardProduct => ({
  id: 'card-1',
  name: 'Test',
  amounts,
  priceRange: toPriceRange(amounts),
  currency: 'USD',
  currencySymbol: '$',
  description: [],
  categories: [],
  countries: ['US'],
});

const range = (min: number, max: number, step: number): GiftCardAmountRange => ({ min, max, step });
const fixedCard = withAmounts({ fixed: [25, 50, 100], ranges: [] });
const rangeCard = (step: number) => withAmounts({ fixed: [], ranges: [range(25, 100, step)] });

describe('validateGiftCardAmount', () => {
  it('accepts only listed values when there is no free range', () => {
    expect(validateGiftCardAmount(fixedCard, 50)).toEqual({ ok: true });
    expect(validateGiftCardAmount(fixedCard, 51)).toEqual({ ok: false, reason: 'notOffered' });
    expect(validateGiftCardAmount(fixedCard, null)).toEqual({ ok: false, reason: 'empty' });
  });

  it('bounds a free range and reports the limit', () => {
    expect(validateGiftCardAmount(rangeCard(0.01), 37.5)).toEqual({ ok: true });
    expect(validateGiftCardAmount(rangeCard(0.01), 10)).toEqual({
      ok: false,
      reason: 'belowMinimum',
      limit: 25,
    });
    expect(validateGiftCardAmount(rangeCard(0.01), 500)).toEqual({
      ok: false,
      reason: 'aboveMaximum',
      limit: 100,
    });
  });

  it('accepts cents on a one-cent step without float error', () => {
    expect(validateGiftCardAmount(rangeCard(0.01), 40.07)).toEqual({ ok: true });
    expect(validateGiftCardAmount(rangeCard(0.01), 99.99)).toEqual({ ok: true });
  });

  it('rejects an amount off a whole-unit step', () => {
    expect(validateGiftCardAmount(rangeCard(1), 40)).toEqual({ ok: true });
    expect(validateGiftCardAmount(rangeCard(1), 40.5)).toEqual({
      ok: false,
      reason: 'offStep',
      limit: 1,
    });
  });

  it('does not offer an amount in the gap between two ranges', () => {
    const disjoint = withAmounts({ fixed: [], ranges: [range(5, 50, 1), range(100, 500, 1)] });

    expect(validateGiftCardAmount(disjoint, 20)).toEqual({ ok: true });
    expect(validateGiftCardAmount(disjoint, 250)).toEqual({ ok: true });
    expect(validateGiftCardAmount(disjoint, 75)).toEqual({ ok: false, reason: 'notOffered' });
  });

  it('accepts a listed value outside the free range on a mixed card', () => {
    const mixed = withAmounts({ fixed: [15, 1000], ranges: [range(25, 100, 5)] });

    expect(validateGiftCardAmount(mixed, 1000)).toEqual({ ok: true });
    expect(validateGiftCardAmount(mixed, 30)).toEqual({ ok: true });
    expect(validateGiftCardAmount(mixed, 200)).toEqual({
      ok: false,
      reason: 'aboveMaximum',
      limit: 100,
    });
  });
});
