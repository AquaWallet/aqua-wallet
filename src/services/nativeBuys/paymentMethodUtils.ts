import type { NativeBuysQuote, NativeBuysQuoteMethod } from './types';
import type { TFunction } from 'i18next';

export function getDefaultPaymentMethod(quote: NativeBuysQuote | null): string | null {
  return quote?.methods[0]?.type ?? null;
}

export function isValidPaymentMethod(
  quote: NativeBuysQuote | null,
  method: string | null,
): boolean {
  if (!quote || !method) return false;
  const normalized = method.toLowerCase();
  return quote.methods.some(m => m.type.toLowerCase() === normalized);
}

export function resolvePaymentMethod(
  quote: NativeBuysQuote | null,
  selected: string | null,
): string | null {
  if (isValidPaymentMethod(quote, selected)) return selected;
  return getDefaultPaymentMethod(quote);
}

export function findPaymentMethod(
  quote: NativeBuysQuote | null,
  methodType: string | null,
): NativeBuysQuoteMethod | null {
  if (!quote || !methodType) return null;
  const normalized = methodType.toLowerCase();
  return quote.methods.find(m => m.type.toLowerCase() === normalized) ?? null;
}

/** Parsed fiat min/max for a quote method. Missing/invalid bounds ⇒ null (no limit). */
export function getPaymentMethodBounds(
  quote: NativeBuysQuote | null,
  methodType: string | null,
): { min: number | null; max: number | null } {
  const method = findPaymentMethod(quote, methodType);
  if (!method) return { min: null, max: null };

  const min = parseFloat(method.min);
  const max = parseFloat(method.max);
  return {
    min: Number.isFinite(min) && min > 0 ? min : null,
    max: Number.isFinite(max) && max > 0 ? max : null,
  };
}

export function formatPaymentMethodLabel(type: string, t: TFunction): string {
  switch (type.toUpperCase()) {
    case 'CASH':
      return t('nativeBuysPaymentMethodCash');
    case 'CARD':
      return t('nativeBuysPaymentMethodCard');
    default:
      return type;
  }
}
