/**
 * validateClipboardAmount Tests
 *
 * Covers the clipboard paste validation logic for the send amount screen.
 * The function maps a raw clipboard string to { value (sats), display } or null.
 *
 * Axes tested:
 *   - asset type (BTC, L-BTC, USDT)
 *   - display unit (BTC, Sats, Bits)
 *   - currency locale (USD vs EUR — affects decimal/thousands separators)
 *   - invalid / zero / negative inputs → null
 */

jest.mock('../../src/services/gdk/NativeGdk', () => ({}));
jest.mock('../../src/services/price/ExchangeRateService', () => ({
  exchangeRateService: { getCurrentRate: jest.fn() },
}));

import { validateClipboardAmount } from '../../src/services/utils/validate/validateClipboard';
import { DisplayUnit } from '../../src/services/utils/units';
import { CurrencyCode } from '../../src/services/utils/types';
import { Asset, AssetId } from '../../src/services/wallet/types';

const btc = Asset.fromId(AssetId.BTC);
const lbtc = Asset.fromId(AssetId.LBTC);
const usdt = Asset.fromId(AssetId.USDT_LIQUID);

// ============================================================================
// Null cases — anything that should NOT show a paste tile
// ============================================================================

describe('returns null for invalid inputs', () => {
  it('empty string', () => {
    expect(validateClipboardAmount('', btc, DisplayUnit.BTC, CurrencyCode.USD)).toBeNull();
  });

  it('non-numeric text', () => {
    expect(validateClipboardAmount('hello', btc, DisplayUnit.BTC, CurrencyCode.USD)).toBeNull();
  });

  it('zero BTC', () => {
    expect(validateClipboardAmount('0', btc, DisplayUnit.BTC, CurrencyCode.USD)).toBeNull();
  });

  it('zero sats', () => {
    expect(validateClipboardAmount('0', btc, DisplayUnit.Sats, CurrencyCode.USD)).toBeNull();
  });

  it('zero USDT', () => {
    expect(validateClipboardAmount('0', usdt, DisplayUnit.BTC, CurrencyCode.USD)).toBeNull();
  });

  it('whitespace only', () => {
    expect(validateClipboardAmount('   ', btc, DisplayUnit.BTC, CurrencyCode.USD)).toBeNull();
  });

  it('address-like string', () => {
    expect(
      validateClipboardAmount(
        'bc1qxy2kgdygjrsqtzq2n0yrf249',
        btc,
        DisplayUnit.BTC,
        CurrencyCode.USD,
      ),
    ).toBeNull();
  });
});

// ============================================================================
// BTC asset — BTC unit
// ============================================================================

describe('BTC asset, BTC unit (USD)', () => {
  it('1 BTC → 100,000,000 sats, displays without ticker', () => {
    const result = validateClipboardAmount('1', btc, DisplayUnit.BTC, CurrencyCode.USD);
    expect(result).not.toBeNull();
    expect(result!.value).toBe(100_000_000);
    expect(result!.display).toContain('1');
  });

  it('0.5 BTC → 50,000,000 sats', () => {
    const result = validateClipboardAmount('0.5', btc, DisplayUnit.BTC, CurrencyCode.USD);
    expect(result!.value).toBe(50_000_000);
  });

  it('0.00000001 BTC → 1 sat', () => {
    const result = validateClipboardAmount('0.00000001', btc, DisplayUnit.BTC, CurrencyCode.USD);
    expect(result!.value).toBe(1);
  });

  it('0.12345678 BTC → 12,345,678 sats', () => {
    const result = validateClipboardAmount('0.12345678', btc, DisplayUnit.BTC, CurrencyCode.USD);
    expect(result!.value).toBe(12_345_678);
  });

  it('amount with thousands separator (10,000 BTC)', () => {
    const result = validateClipboardAmount('10,000', btc, DisplayUnit.BTC, CurrencyCode.USD);
    expect(result!.value).toBe(1_000_000_000_000);
  });

  it('thin-space formatted amount from BTC display', () => {
    // BTC amounts are displayed with thin-space fractional grouping
    const result = validateClipboardAmount('0.12 345 678', btc, DisplayUnit.BTC, CurrencyCode.USD);
    expect(result!.value).toBe(12_345_678);
  });
});

// ============================================================================
// BTC asset — Sats unit
// ============================================================================

describe('BTC asset, Sats unit (USD)', () => {
  it('100,000,000 sats → 1 BTC in sats', () => {
    const result = validateClipboardAmount('100000000', btc, DisplayUnit.Sats, CurrencyCode.USD);
    expect(result!.value).toBe(100_000_000);
  });

  it('1 sat', () => {
    const result = validateClipboardAmount('1', btc, DisplayUnit.Sats, CurrencyCode.USD);
    expect(result!.value).toBe(1);
  });

  it('12,345 sats with separator', () => {
    const result = validateClipboardAmount('12,345', btc, DisplayUnit.Sats, CurrencyCode.USD);
    expect(result!.value).toBe(12_345);
  });

  it('display is a formatted integer (no decimals)', () => {
    // Sats are integers — display should not contain a decimal separator
    const result = validateClipboardAmount('12345', btc, DisplayUnit.Sats, CurrencyCode.USD);
    expect(result!.display).not.toContain('.');
    expect(result!.display).not.toContain(',0');
  });
});

// ============================================================================
// BTC asset — Bits unit
// ============================================================================

describe('BTC asset, Bits unit (USD)', () => {
  it('1 bit → 100 sats', () => {
    const result = validateClipboardAmount('1', btc, DisplayUnit.Bits, CurrencyCode.USD);
    expect(result!.value).toBe(100);
  });

  it('0.5 bits → 50 sats', () => {
    const result = validateClipboardAmount('0.5', btc, DisplayUnit.Bits, CurrencyCode.USD);
    expect(result!.value).toBe(50);
  });

  it('1,000,000 bits → 1 BTC', () => {
    const result = validateClipboardAmount('1,000,000', btc, DisplayUnit.Bits, CurrencyCode.USD);
    expect(result!.value).toBe(100_000_000);
  });
});

// ============================================================================
// L-BTC asset
// ============================================================================

describe('L-BTC asset', () => {
  it('1 L-BTC → 100,000,000 sats', () => {
    const result = validateClipboardAmount('1', lbtc, DisplayUnit.BTC, CurrencyCode.USD);
    expect(result!.value).toBe(100_000_000);
  });

  it('0.5 L-BTC → 50,000,000 sats', () => {
    const result = validateClipboardAmount('0.5', lbtc, DisplayUnit.BTC, CurrencyCode.USD);
    expect(result!.value).toBe(50_000_000);
  });

  it('sats unit works the same as BTC', () => {
    const result = validateClipboardAmount('12345', lbtc, DisplayUnit.Sats, CurrencyCode.USD);
    expect(result!.value).toBe(12_345);
  });
});

// ============================================================================
// USDT asset — displayUnit is ignored for non-BTC assets
// ============================================================================

describe('USDT asset', () => {
  it('1 USDT → 100,000,000 smallest units', () => {
    const result = validateClipboardAmount('1', usdt, DisplayUnit.BTC, CurrencyCode.USD);
    expect(result!.value).toBe(100_000_000);
  });

  it('0.5 USDT → 50,000,000 smallest units', () => {
    const result = validateClipboardAmount('0.5', usdt, DisplayUnit.BTC, CurrencyCode.USD);
    expect(result!.value).toBe(50_000_000);
  });

  it('100 USDT', () => {
    const result = validateClipboardAmount('100', usdt, DisplayUnit.BTC, CurrencyCode.USD);
    expect(result!.value).toBe(10_000_000_000);
  });

  it('displayUnit has no effect on value (BTC vs Sats)', () => {
    const withBtcUnit = validateClipboardAmount('1', usdt, DisplayUnit.BTC, CurrencyCode.USD);
    const withSatsUnit = validateClipboardAmount('1', usdt, DisplayUnit.Sats, CurrencyCode.USD);
    expect(withBtcUnit!.value).toBe(withSatsUnit!.value);
  });

  it('zero USDT → null', () => {
    expect(validateClipboardAmount('0', usdt, DisplayUnit.BTC, CurrencyCode.USD)).toBeNull();
  });
});

// ============================================================================
// EUR locale — comma decimal, dot thousands
// ============================================================================

describe('EUR locale (comma decimal, dot thousands)', () => {
  it('0,5 BTC (comma decimal) → 50,000,000 sats', () => {
    const result = validateClipboardAmount('0,5', btc, DisplayUnit.BTC, CurrencyCode.EUR);
    expect(result!.value).toBe(50_000_000);
  });

  it('1.000 sats (dot thousands) → 1,000 sats', () => {
    const result = validateClipboardAmount('1.000', btc, DisplayUnit.Sats, CurrencyCode.EUR);
    expect(result!.value).toBe(1_000);
  });

  it('1.234,56 bits', () => {
    const result = validateClipboardAmount('1.234,56', btc, DisplayUnit.Bits, CurrencyCode.EUR);
    expect(result!.value).toBe(123_456);
  });

  it('0,5 USDT', () => {
    const result = validateClipboardAmount('0,5', usdt, DisplayUnit.BTC, CurrencyCode.EUR);
    expect(result!.value).toBe(50_000_000);
  });

  it('BTC unit: 0,001 (comma decimal) → 100,000 sats, not 1 BTC', () => {
    // "0,001" in EUR means 0.001 BTC — comma is the decimal separator, not thousands
    const result = validateClipboardAmount('0,001', btc, DisplayUnit.BTC, CurrencyCode.EUR);
    expect(result!.value).toBe(100_000);
  });

  it('Sats unit: 1.800 (dot thousands) → 1,800 sats, not 2', () => {
    // "1.800" in EUR means 1800 sats — dot is the thousands separator, not decimal
    const result = validateClipboardAmount('1.800', btc, DisplayUnit.Sats, CurrencyCode.EUR);
    expect(result!.value).toBe(1_800);
  });
});

// ============================================================================
// display string shape
// ============================================================================

describe('display string', () => {
  it('BTC unit: contains BTC-formatted value', () => {
    const result = validateClipboardAmount('0.5', btc, DisplayUnit.BTC, CurrencyCode.USD);
    // BTC display uses thin-space fractional grouping, no ticker by default
    expect(result!.display).toBeTruthy();
    expect(typeof result!.display).toBe('string');
  });

  it('Sats unit: display changes relative to BTC unit display', () => {
    const sats = validateClipboardAmount('100000000', btc, DisplayUnit.Sats, CurrencyCode.USD);
    const btcUnit = validateClipboardAmount('1', btc, DisplayUnit.BTC, CurrencyCode.USD);
    // Same value, different display format
    expect(sats!.value).toBe(btcUnit!.value);
    expect(sats!.display).not.toBe(btcUnit!.display);
  });

  it('USDT display differs from BTC display for same raw string', () => {
    const usdtResult = validateClipboardAmount('1', usdt, DisplayUnit.BTC, CurrencyCode.USD);
    const btcResult = validateClipboardAmount('1', btc, DisplayUnit.BTC, CurrencyCode.USD);
    expect(usdtResult!.display).not.toBe(btcResult!.display);
  });
});
