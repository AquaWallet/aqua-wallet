import { isValidCurrencyCode } from '../settings/types';
import { getCurrencyFormat } from '../utils/helpers';
import { utilsService } from '../utils/UtilsService';
import { CurrencyCode } from '../utils/types';
import { validationService } from '../validation/ValidationService';
import type {
  GiftCardAmountRange,
  GiftCardAmounts,
  GiftCardPriceRange,
  GiftCardProduct,
  GiftCardSummary,
} from './types';

const FALLBACK_DECIMAL_PLACES = 2;

/** The currency fields products and order summaries share. */
interface GiftCardMoney {
  currency: string;
  currencySymbol: string | null;
}

function currencyDecimalPlaces(money: GiftCardMoney): number {
  return isValidCurrencyCode(money.currency)
    ? getCurrencyFormat(money.currency).decimalPlaces
    : FALLBACK_DECIMAL_PLACES;
}

function displayDecimalPlaces(amount: number, money: GiftCardMoney): number {
  return Number.isInteger(amount) ? 0 : currencyDecimalPlaces(money);
}

function formatFaceValue(amount: number, money: GiftCardMoney, decimalPlaces: number): string {
  if (isValidCurrencyCode(money.currency)) {
    return utilsService.format.fiat(amount, money.currency, { decimalPlaces });
  }
  const digits = utilsService.format.fiat(amount, CurrencyCode.USD, {
    decimalPlaces,
    withSymbol: false,
  });
  return `${money.currencySymbol ?? ''}${digits}`;
}

/** The only marker for a currency the app doesn't know whose provider sent no symbol ("100 AED"). */
function currencySuffix(money: GiftCardMoney): string {
  return !isValidCurrencyCode(money.currency) && !money.currencySymbol ? ` ${money.currency}` : '';
}

export function markUnknownCurrencyDigits(digits: string, money: GiftCardMoney): string {
  return `${money.currencySymbol ?? ''}${digits}${currencySuffix(money)}`;
}

/** Face values stay in the card's own currency, never converted. */
export function formatGiftCardAmount(
  amount: number,
  money: GiftCardMoney,
  decimalPlaces: number = displayDecimalPlaces(amount, money),
): string {
  return `${formatFaceValue(amount, money, decimalPlaces)}${currencySuffix(money)}`;
}

export function toPriceRange(amounts: GiftCardAmounts): GiftCardPriceRange | undefined {
  const bounds = [...amounts.fixed, ...amounts.ranges.flatMap(({ min, max }) => [min, max])];
  return bounds.length > 0 ? { min: Math.min(...bounds), max: Math.max(...bounds) } : undefined;
}

function formatSpanBody({ min, max }: GiftCardPriceRange, money: GiftCardMoney): string {
  const format = (value: number) =>
    formatFaceValue(value, money, displayDecimalPlaces(value, money));
  return min === max ? format(min) : `${format(min)} - ${format(max)}`;
}

/** Several spans share one currency suffix: "5 - 50, 100 - 500 AED". */
export function formatGiftCardSpans(spans: GiftCardPriceRange[], money: GiftCardMoney): string {
  if (spans.length === 0) {
    return '';
  }
  return `${spans.map(span => formatSpanBody(span, money)).join(', ')}${currencySuffix(money)}`;
}

export function formatGiftCardRange(product: GiftCardSummary): string {
  return product.priceRange ? formatGiftCardSpans([product.priceRange], product) : '';
}

function fractionDigits(value: number): number {
  const [, fraction = ''] = String(value).split('.');
  return fraction.length;
}

/**
 * How many decimals free entry needs: enough for every step and every starting
 * point (a whole-unit step from 2.50 still lands on .50).
 */
export function freeAmountDecimalPlaces(ranges: GiftCardAmountRange[]): number {
  return Math.max(
    0,
    ...ranges.flatMap(({ min, step }) => [fractionDigits(min), fractionDigits(step)]),
  );
}

/** Absorbs float error from major-unit arithmetic (e.g. 10.05 / 0.01). */
const STEP_EPSILON = 1e-6;

function isOnStep(amount: number, { min, step }: GiftCardAmountRange): boolean {
  const steps = (amount - min) / step;
  return Math.abs(steps - Math.round(steps)) < STEP_EPSILON;
}

type GiftCardAmountCheck =
  | { ok: true }
  | { ok: false; reason: 'empty' | 'notOffered' }
  | { ok: false; reason: 'belowMinimum' | 'aboveMaximum' | 'offStep'; limit: number };

/**
 * A listed face value is always accepted; anything else needs a free-amount
 * range to fall inside, on one of its steps counted from that range's `min`.
 * An amount in the gap between two ranges is simply not offered.
 */
export function validateGiftCardAmount(
  product: GiftCardProduct,
  amount: number | null,
): GiftCardAmountCheck {
  if (amount == null) {
    return { ok: false, reason: 'empty' };
  }
  const { fixed, ranges } = product.amounts;
  if (fixed.includes(amount)) {
    return { ok: true };
  }
  if (ranges.length === 0) {
    return { ok: false, reason: 'notOffered' };
  }
  const result = validationService.validateAmount({
    amount,
    min: Math.min(...ranges.map(range => range.min)),
    max: Math.max(...ranges.map(range => range.max)),
  });
  if (!result.ok) {
    if (result.reason === 'belowMinimum' || result.reason === 'aboveMaximum') {
      return { ok: false, reason: result.reason, limit: result.limit };
    }
    return { ok: false, reason: 'empty' };
  }
  const containing = ranges.filter(range => amount >= range.min && amount <= range.max);
  if (containing.length === 0) {
    return { ok: false, reason: 'notOffered' };
  }
  if (!containing.some(range => isOnStep(amount, range))) {
    return { ok: false, reason: 'offStep', limit: containing[0].step };
  }
  return { ok: true };
}
