import type { NumpadKey } from '../../types/numpad';

/** Applies one numpad key to a raw fiat string ("." as the decimal point, no grouping). */
export function applyFiatNumpadKey(raw: string, key: NumpadKey, maxDecimalPlaces: number): string {
  if (key.type === 'backspace') return raw.slice(0, -1);
  if (key.type === 'decimal') {
    if (raw.includes('.')) return raw;
    return raw === '' ? '0.' : `${raw}.`;
  }
  const dotIndex = raw.indexOf('.');
  if (dotIndex !== -1 && raw.length - dotIndex - 1 >= maxDecimalPlaces) return raw;
  if (raw === '0') return key.value;
  return raw + key.value;
}
