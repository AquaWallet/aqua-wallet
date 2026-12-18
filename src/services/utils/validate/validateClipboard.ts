import { parseAmountToSmallestUnit } from '../parse/parse';
import { formatCrypto } from '../format/format';
import { DisplayUnit } from '../units';
import { CurrencyCode } from '../types';
import { Asset } from '../../wallet/types';

export interface ClipboardAmountResult {
  value: number;
  display: string;
}

export function validateClipboardAmount(
  text: string,
  asset: Asset,
  unit: DisplayUnit,
  currency: CurrencyCode,
): ClipboardAmountResult | null {
  const amount = parseAmountToSmallestUnit(text, asset, unit, currency);
  if (!isFinite(amount) || amount <= 0) return null;
  return {
    value: amount,
    display: formatCrypto(amount, asset, unit, currency),
  };
}
