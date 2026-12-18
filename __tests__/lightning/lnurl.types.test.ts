/**
 * LNURL Types Tests
 *
 * Tests for pure functions in lnurl.types.ts:
 * - millisatsToSats / satsToMillisats conversions
 * - parseLnurlPayParams
 * - parseLnurlPayResult
 */

// Standard project mocks
jest.mock('../../src/services/gdk/NativeGdk', () => ({}));
jest.mock('../../src/services/price/ExchangeRateService', () => ({
  exchangeRateService: { getCurrentRate: jest.fn() },
}));

import {
  millisatsToSats,
  satsToMillisats,
  parseLnurlPayParams,
  parseLnurlPayResult,
} from '../../src/services/lightning/lnurl.types';
import { createMockPayRequestJson, createMockPayResultJson } from '../kit/vectors/invoices';

// ============================================================================
// millisatsToSats
// ============================================================================

describe('millisatsToSats', () => {
  it('should convert 1000 millisats to 1 sat', () => {
    expect(millisatsToSats(1_000)).toBe(1);
  });

  it('should convert 100 billion millisats to 100 million sats (1 BTC)', () => {
    expect(millisatsToSats(100_000_000_000)).toBe(100_000_000);
  });

  it('should handle zero', () => {
    expect(millisatsToSats(0)).toBe(0);
  });

  it('should floor fractional results (1500 → 1, not 2)', () => {
    expect(millisatsToSats(1_500)).toBe(1);
  });

  it('should floor sub-sat values to zero (999 → 0)', () => {
    expect(millisatsToSats(999)).toBe(0);
  });

  it('should floor 1 millisat to 0', () => {
    expect(millisatsToSats(1)).toBe(0);
  });

  it('should handle negative values with floor behavior', () => {
    expect(millisatsToSats(-2_000)).toBe(-2);
  });
});

// ============================================================================
// satsToMillisats
// ============================================================================

describe('satsToMillisats', () => {
  it('should convert 1 sat to 1000 millisats', () => {
    expect(satsToMillisats(1)).toBe(1_000);
  });

  it('should convert 100 million sats (1 BTC) to 100 billion millisats', () => {
    expect(satsToMillisats(100_000_000)).toBe(100_000_000_000);
  });

  it('should handle zero', () => {
    expect(satsToMillisats(0)).toBe(0);
  });
});

// ============================================================================
// parseLnurlPayParams
// ============================================================================

describe('parseLnurlPayParams', () => {
  describe('complete valid JSON', () => {
    it('should parse all fields correctly', () => {
      const json = createMockPayRequestJson();
      const result = parseLnurlPayParams(json);

      expect(result.tag).toBe('payRequest');
      expect(result.callback).toBe('https://service.com/callback');
      expect(result.minSendable).toBe(1_000);
      expect(result.maxSendable).toBe(100_000_000_000);
      expect(result.metadata).toBe('[["text/plain","Pay to service"]]');
    });

    it('should compute minSendableSats from millisats', () => {
      const json = createMockPayRequestJson({ minSendable: 10_000 });
      const result = parseLnurlPayParams(json);

      expect(result.minSendableSats).toBe(10); // 10000 millisats = 10 sats
    });

    it('should compute maxSendableSats from millisats', () => {
      const json = createMockPayRequestJson({ maxSendable: 50_000_000 });
      const result = parseLnurlPayParams(json);

      expect(result.maxSendableSats).toBe(50_000); // 50M millisats = 50k sats
    });

    it('should set isFixedAmount true when min === max', () => {
      const json = createMockPayRequestJson({
        minSendable: 5_000_000,
        maxSendable: 5_000_000,
      });
      const result = parseLnurlPayParams(json);

      expect(result.isFixedAmount).toBe(true);
    });

    it('should set isFixedAmount false when min !== max', () => {
      const json = createMockPayRequestJson({
        minSendable: 1_000,
        maxSendable: 100_000_000,
      });
      const result = parseLnurlPayParams(json);

      expect(result.isFixedAmount).toBe(false);
    });
  });

  describe('missing fields', () => {
    it('should default minSendable to 0 when missing', () => {
      const json = createMockPayRequestJson();
      delete json.minSendable;
      const result = parseLnurlPayParams(json);

      expect(result.minSendable).toBe(0);
      expect(result.minSendableSats).toBe(0);
    });

    it('should default maxSendable to 0 when missing', () => {
      const json = createMockPayRequestJson();
      delete json.maxSendable;
      const result = parseLnurlPayParams(json);

      expect(result.maxSendable).toBe(0);
      expect(result.maxSendableSats).toBe(0);
    });

    it('should default metadata to null when missing', () => {
      const json = createMockPayRequestJson();
      delete json.metadata;
      const result = parseLnurlPayParams(json);

      expect(result.metadata).toBeNull();
    });
  });

  describe('edge cases', () => {
    it('should handle zero for both min and max', () => {
      const json = createMockPayRequestJson({
        minSendable: 0,
        maxSendable: 0,
      });
      const result = parseLnurlPayParams(json);

      expect(result.minSendableSats).toBe(0);
      expect(result.maxSendableSats).toBe(0);
      expect(result.isFixedAmount).toBe(true);
    });

    it('should handle very large millisat values', () => {
      // 21M BTC in millisats = 21_000_000 * 100_000_000 * 1000
      const largeMillisats = 2_100_000_000_000_000;
      const json = createMockPayRequestJson({
        minSendable: 1_000,
        maxSendable: largeMillisats,
      });
      const result = parseLnurlPayParams(json);

      expect(result.maxSendableSats).toBe(2_100_000_000_000); // 21M BTC in sats
    });
  });
});

// ============================================================================
// parseLnurlPayResult
// ============================================================================

describe('parseLnurlPayResult', () => {
  describe('with success action', () => {
    it('should parse pr and success action with all fields', () => {
      const json = createMockPayResultJson({
        successAction: {
          tag: 'url',
          description: 'Open this link',
          url: 'https://example.com/receipt',
          message: null,
        },
      });
      const result = parseLnurlPayResult(json);

      expect(result.pr).toBe(json.pr);
      expect(result.successAction).toEqual({
        tag: 'url',
        description: 'Open this link',
        url: 'https://example.com/receipt',
        message: null,
      });
    });

    it('should parse success action with only tag field', () => {
      const json = createMockPayResultJson({
        successAction: { tag: 'message' },
      });
      const result = parseLnurlPayResult(json);

      expect(result.successAction).toEqual({
        tag: 'message',
        description: null,
        url: null,
        message: null,
      });
    });

    it('should parse success action with message tag', () => {
      const json = createMockPayResultJson({
        successAction: {
          tag: 'message',
          message: 'Payment received!',
        },
      });
      const result = parseLnurlPayResult(json);

      expect(result.successAction!.tag).toBe('message');
      expect(result.successAction!.message).toBe('Payment received!');
    });

    it('should parse success action with url tag', () => {
      const json = createMockPayResultJson({
        successAction: {
          tag: 'url',
          url: 'https://example.com/download',
          description: 'Download your file',
        },
      });
      const result = parseLnurlPayResult(json);

      expect(result.successAction!.tag).toBe('url');
      expect(result.successAction!.url).toBe('https://example.com/download');
      expect(result.successAction!.description).toBe('Download your file');
    });
  });

  describe('without success action', () => {
    it('should set successAction to null when absent', () => {
      const json = createMockPayResultJson();
      delete json.successAction;
      const result = parseLnurlPayResult(json);

      expect(result.successAction).toBeNull();
    });

    it('should set successAction to null when explicitly null', () => {
      const json = createMockPayResultJson({ successAction: null });
      const result = parseLnurlPayResult(json);

      expect(result.successAction).toBeNull();
    });
  });

  describe('disposable field', () => {
    it('should parse disposable true', () => {
      const json = createMockPayResultJson({ disposable: true });
      const result = parseLnurlPayResult(json);

      expect(result.disposable).toBe(true);
    });

    it('should parse disposable false', () => {
      const json = createMockPayResultJson({ disposable: false });
      const result = parseLnurlPayResult(json);

      expect(result.disposable).toBe(false);
    });

    it('should default disposable to false when missing', () => {
      const json = createMockPayResultJson();
      delete json.disposable;
      const result = parseLnurlPayResult(json);

      expect(result.disposable).toBe(false);
    });
  });
});
