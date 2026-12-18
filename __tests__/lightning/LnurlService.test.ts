/**
 * LnurlService Tests
 *
 * Tests for the LNURL service methods:
 * - convertLightningAddressToUrl
 * - fetchParams
 * - callLnurlPay
 * - resolveAddress
 */

// Standard project mocks
jest.mock('../../src/services/gdk/NativeGdk', () => ({}));
jest.mock('../../src/services/price/ExchangeRateService', () => ({
  exchangeRateService: { getCurrentRate: jest.fn() },
}));

import { bech32 } from 'bech32';
import { lnurlService } from '../../src/services/lightning/LnurlService';
import { logger } from '../../src/utils/logger';
import { LnurlException, LnurlFailure } from '../../src/services/lightning/lnurlErrors';
import type { LnurlParseResult } from '../../src/services/lightning/lnurl.types';
import {
  VALID_LNURL_BECH32_1,
  VALID_LNURL_DECODED_URL_1,
  VALID_LN_ADDRESS_1,
  WELLKNOWN_URL_1,
  VALID_LN_ADDRESS_2,
  WELLKNOWN_URL_2,
  LUD17_PAY_URL,
  MOCK_BOLT11_INVOICE,
  BOLT11_2500U,
  BOLT11_NO_AMOUNT,
  BOLT11_SPEC_TIMESTAMP,
  expiresAt,
  createMockPayRequestJson,
  createMockWithdrawRequestJson,
  createMockPayResultJson,
  createMockErrorJson,
  createMockFetchResponse,
} from '../kit/vectors/invoices';

// Narrow an LnurlParseResult to one arm, failing loudly on the wrong one so a result
// tagged as the wrong kind reads as that mismatch rather than as an undefined field.
const expectPay = (result: LnurlParseResult) => {
  if (result.kind !== 'pay') throw new Error(`Expected a pay result, got "${result.kind}"`);
  return result.payParams;
};

const expectWithdraw = (result: LnurlParseResult) => {
  if (result.kind !== 'withdraw')
    throw new Error(`Expected a withdraw result, got "${result.kind}"`);
  return result.withdrawParams;
};

const expectLnurlError = (result: LnurlParseResult) => {
  if (result.kind !== 'error') throw new Error(`Expected an error result, got "${result.kind}"`);
  return result.error;
};

const DISALLOWED_CALLBACKS: [string, string][] = [
  ['plain http to a clearnet host', 'http://pay.example/callback'],
  ['http to a host that only looks like an onion', 'http://attacker.example\\.onion/callback'],
  ['a non-http scheme', 'ftp://pay.example/callback'],
];

const BECH32_LIMIT = 2000;
const COFFEE_WORDS = bech32.decode(BOLT11_2500U.value, BECH32_LIMIT).words;
// The decoder checks only the bech32 checksum, never the signature, so a new prefix still decodes.
const coffeeWithPrefix = (prefix: string): string =>
  bech32.encode(prefix, COFFEE_WORDS, BECH32_LIMIT);
const COFFEE_AMOUNT = 250_000;
const COFFEE_EXPIRES_AT = expiresAt(BOLT11_2500U);
const EXPIRY_GRACE_SECONDS = 60;

// ============================================================================
// Fetch mock setup
// ============================================================================

let mockFetch: jest.Mock;
const originalFetch = global.fetch;

beforeEach(() => {
  jest.useFakeTimers();
  mockFetch = jest.fn();
  global.fetch = mockFetch;
});

afterEach(() => {
  jest.useRealTimers();
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

describe('LnurlService', () => {
  // ============================================================================
  // convertLightningAddressToUrl
  // ============================================================================

  describe('convertLightningAddressToUrl', () => {
    it('should convert user@domain.com to well-known URL', () => {
      expect(lnurlService.convertLightningAddressToUrl(VALID_LN_ADDRESS_1)).toBe(WELLKNOWN_URL_1);
    });

    it('should convert another valid lightning address', () => {
      expect(lnurlService.convertLightningAddressToUrl(VALID_LN_ADDRESS_2)).toBe(WELLKNOWN_URL_2);
    });

    it('should handle dotted usernames', () => {
      expect(lnurlService.convertLightningAddressToUrl('satoshi.nakamoto@bitcoin.org')).toBe(
        'https://bitcoin.org/.well-known/lnurlp/satoshi.nakamoto',
      );
    });

    it('should handle subdomains', () => {
      expect(lnurlService.convertLightningAddressToUrl('test@pay.example.co.uk')).toBe(
        'https://pay.example.co.uk/.well-known/lnurlp/test',
      );
    });

    it('should return null for missing @ symbol', () => {
      expect(lnurlService.convertLightningAddressToUrl('notanemailformat')).toBeNull();
    });

    it('should return null for empty string', () => {
      expect(lnurlService.convertLightningAddressToUrl('')).toBeNull();
    });

    it('should return null for @ with no domain TLD', () => {
      expect(lnurlService.convertLightningAddressToUrl('user@localhost')).toBeNull();
    });

    it('should return null for @ with no user', () => {
      expect(lnurlService.convertLightningAddressToUrl('@domain.com')).toBeNull();
    });
  });

  // ============================================================================
  // fetchParams
  // ============================================================================

  describe('fetchParams', () => {
    describe('happy path', () => {
      it('should return payParams for valid payRequest response', async () => {
        const json = createMockPayRequestJson();
        mockFetch.mockResolvedValue(createMockFetchResponse(json));

        const result = await lnurlService.fetchParams('https://service.com/lnurl');

        expect(result.kind).toBe('pay');
        expect(expectPay(result).tag).toBe('payRequest');
        expect(expectPay(result).callback).toBe('https://service.com/callback');
        expect(expectPay(result).minSendableSats).toBe(1); // 1000 millisats = 1 sat
        expect(expectPay(result).maxSendableSats).toBe(100_000_000); // 100B millisats = 100M sats
      });

      it('should pass Accept: application/json header', async () => {
        mockFetch.mockResolvedValue(createMockFetchResponse(createMockPayRequestJson()));

        await lnurlService.fetchParams('https://service.com/lnurl');

        expect(mockFetch).toHaveBeenCalledWith(
          'https://service.com/lnurl',
          expect.objectContaining({
            headers: { Accept: 'application/json' },
          }),
        );
      });

      it('should parse fixed-amount pay request', async () => {
        const json = createMockPayRequestJson({
          minSendable: 5_000_000,
          maxSendable: 5_000_000,
        });
        mockFetch.mockResolvedValue(createMockFetchResponse(json));

        const result = await lnurlService.fetchParams('https://service.com/lnurl');

        expect(expectPay(result).isFixedAmount).toBe(true);
        expect(expectPay(result).minSendableSats).toBe(5_000);
        expect(expectPay(result).maxSendableSats).toBe(5_000);
      });
    });

    describe('server error', () => {
      // getalby.com answers an unknown user with a 404, coinos.io with a plain-text 500.
      it.each([
        { status: 404, body: { status: 404, error: 'Not Found' } },
        { status: 500, body: null },
      ])('reads a $status as an address that did not resolve', async ({ status, body }) => {
        mockFetch.mockResolvedValue(createMockFetchResponse(body, false, status));

        const result = await lnurlService.fetchParams('https://service.com/lnurl');

        expect(expectLnurlError(result).failure).toBe(LnurlFailure.AddressNotResolved);
      });

      it("keeps the service's reason when an ERROR body comes with a 4xx", async () => {
        mockFetch.mockResolvedValue(
          createMockFetchResponse(createMockErrorJson('No such user'), false, 400),
        );

        const result = await lnurlService.fetchParams('https://service.com/lnurl');

        expect(expectLnurlError(result)).toMatchObject({
          failure: LnurlFailure.ServiceRejected,
          message: 'No such user',
        });
      });
    });

    describe('LNURL error responses', () => {
      it('should return error when response has status: ERROR', async () => {
        const reason = 'Rate limit exceeded';
        const json = createMockErrorJson(reason);
        mockFetch.mockResolvedValue(createMockFetchResponse(json));

        const result = await lnurlService.fetchParams('https://service.com/lnurl');

        expect(result.kind).toBe('error');
        expect(expectLnurlError(result)).toMatchObject({
          failure: LnurlFailure.ServiceRejected,
          message: reason,
        });
      });

      it('should return error with default reason when reason is missing', async () => {
        const json = { status: 'ERROR' };
        mockFetch.mockResolvedValue(createMockFetchResponse(json));

        const result = await lnurlService.fetchParams('https://service.com/lnurl');

        expect(result.kind).toBe('error');
        expect(expectLnurlError(result).failure).toBe(LnurlFailure.ServiceRejected);
      });
    });

    describe('missing/invalid fields', () => {
      it('should return error when response has no tag field', async () => {
        const json = { callback: 'https://service.com/cb', minSendable: 1000 };
        mockFetch.mockResolvedValue(createMockFetchResponse(json));

        const result = await lnurlService.fetchParams('https://service.com/lnurl');

        expect(result.kind).toBe('error');
        expect(expectLnurlError(result).failure).toBe(LnurlFailure.InvalidResponse);
      });

      it('should return error for unsupported tag (channelRequest)', async () => {
        const json = createMockPayRequestJson({ tag: 'channelRequest' });
        mockFetch.mockResolvedValue(createMockFetchResponse(json));

        const result = await lnurlService.fetchParams('https://service.com/lnurl');

        expect(result.kind).toBe('error');
        expect(expectLnurlError(result).failure).toBe(LnurlFailure.UnsupportedType);
      });

      it('should return error when callback is missing', async () => {
        const json = createMockPayRequestJson({ callback: undefined });
        mockFetch.mockResolvedValue(createMockFetchResponse(json));

        const result = await lnurlService.fetchParams('https://service.com/lnurl');

        expect(result.kind).toBe('error');
        expect(expectLnurlError(result).failure).toBe(LnurlFailure.InvalidResponse);
      });

      it.each(DISALLOWED_CALLBACKS)(
        'should refuse pay and withdraw params whose callback is %s',
        async (_case, callback) => {
          for (const json of [
            createMockPayRequestJson({ callback }),
            createMockWithdrawRequestJson({ callback }),
          ]) {
            mockFetch.mockResolvedValue(createMockFetchResponse(json));
            const result = await lnurlService.fetchParams('https://service.com/lnurl');
            expect(expectLnurlError(result).failure).toBe(LnurlFailure.InsecureCallback);
          }
        },
      );

      it('should accept a plain http callback to an onion host', async () => {
        const callback = 'http://abcdef.onion/callback';
        mockFetch.mockResolvedValue(
          createMockFetchResponse(createMockPayRequestJson({ callback })),
        );

        const result = await lnurlService.fetchParams('https://service.com/lnurl');

        expect(expectPay(result).callback).toBe(callback);
      });
    });

    describe('withdrawRequest (LUD-03)', () => {
      it('should parse withdraw params with millisat-to-sat conversion', async () => {
        mockFetch.mockResolvedValue(createMockFetchResponse(createMockWithdrawRequestJson()));

        const result = await lnurlService.fetchParams('https://service.com/lnurl');

        const params = expectWithdraw(result);
        expect(params.callback).toBe('https://service.com/withdraw/callback');
        expect(params.k1).toBe('single-use-token');
        expect(params.minWithdrawableSats).toBe(1_000);
        expect(params.maxWithdrawableSats).toBe(10_000);
        expect(params.isFixedAmount).toBe(false);
        expect(params.defaultDescription).toBe('Redeem your sats');
      });

      it('should flag a voucher whose min equals max as fixed-amount', async () => {
        const json = createMockWithdrawRequestJson({
          minWithdrawable: 33_000_000,
          maxWithdrawable: 33_000_000,
        });
        mockFetch.mockResolvedValue(createMockFetchResponse(json));

        const params = expectWithdraw(await lnurlService.fetchParams('https://service.com/lnurl'));

        expect(params.isFixedAmount).toBe(true);
        expect(params.maxWithdrawableSats).toBe(33_000);
      });

      it.each([
        ['callback', { callback: undefined }],
        ['k1', { k1: undefined }],
      ])('should return error when %s is missing', async (_field, override) => {
        const json = createMockWithdrawRequestJson(override);
        mockFetch.mockResolvedValue(createMockFetchResponse(json));

        const result = await lnurlService.fetchParams('https://service.com/lnurl');

        expect(expectLnurlError(result).failure).toBe(LnurlFailure.InvalidResponse);
      });
    });

    describe('network errors', () => {
      it('should return error on fetch failure', async () => {
        mockFetch.mockRejectedValue(new TypeError('Network request failed'));

        const result = await lnurlService.fetchParams('https://service.com/lnurl');

        expect(result.kind).toBe('error');
        expect(expectLnurlError(result).failure).toBe(LnurlFailure.Unreachable);
      });

      it('should return error on abort/timeout', async () => {
        const abortError = new Error('The operation was aborted');
        abortError.name = 'AbortError';
        mockFetch.mockRejectedValue(abortError);

        const result = await lnurlService.fetchParams('https://service.com/lnurl');

        expect(result.kind).toBe('error');
        expect(expectLnurlError(result).failure).toBe(LnurlFailure.Timeout);
      });

      it('should return error on JSON parse failure', async () => {
        mockFetch.mockResolvedValue({
          ok: true,
          status: 200,
          json: jest.fn().mockRejectedValue(new SyntaxError('Unexpected token')),
        });

        const result = await lnurlService.fetchParams('https://service.com/lnurl');

        expect(expectLnurlError(result).failure).toBe(LnurlFailure.InvalidResponse);
      });
    });
  });

  // ============================================================================
  // callLnurlPay
  // ============================================================================

  describe('callLnurlPay', () => {
    const makePayParams = (callback = 'https://service.com/callback', commentAllowed = 0) => ({
      tag: 'payRequest' as const,
      callback,
      minSendable: 1_000,
      maxSendable: 100_000_000_000,
      metadata: null,
      minSendableSats: 1,
      maxSendableSats: 100_000_000,
      isFixedAmount: false,
      commentAllowed,
    });

    const coffeeResponse = (overrides: Record<string, unknown> = {}) =>
      createMockFetchResponse(createMockPayResultJson({ pr: BOLT11_2500U.value, ...overrides }));

    beforeEach(() => {
      jest.setSystemTime(BOLT11_SPEC_TIMESTAMP * 1_000);
    });

    describe('happy path', () => {
      it('should return invoice for valid callback response', async () => {
        mockFetch.mockResolvedValue(coffeeResponse());

        const result = await lnurlService.callLnurlPay({
          payParams: makePayParams(),
          amountSatoshis: COFFEE_AMOUNT,
        });

        expect(result.pr).toBe(BOLT11_2500U.value);
        expect(result.successAction).toBeNull();
        expect(result.disposable).toBe(false);
      });

      it('should construct callback URL with amount in millisats', async () => {
        mockFetch.mockResolvedValue(coffeeResponse());

        await lnurlService.callLnurlPay({
          payParams: makePayParams(),
          amountSatoshis: COFFEE_AMOUNT,
        });

        expect(mockFetch).toHaveBeenCalledWith(
          'https://service.com/callback?amount=250000000',
          expect.any(Object),
        );
      });

      it('should use & separator when callback already has query params', async () => {
        mockFetch.mockResolvedValue(coffeeResponse());

        await lnurlService.callLnurlPay({
          payParams: makePayParams('https://service.com/callback?key=val'),
          amountSatoshis: COFFEE_AMOUNT,
        });

        expect(mockFetch).toHaveBeenCalledWith(
          'https://service.com/callback?key=val&amount=250000000',
          expect.any(Object),
        );
      });

      it('should use ? separator when callback has no query params', async () => {
        mockFetch.mockResolvedValue(coffeeResponse());

        await lnurlService.callLnurlPay({
          payParams: makePayParams('https://service.com/cb'),
          amountSatoshis: COFFEE_AMOUNT,
        });

        expect(mockFetch).toHaveBeenCalledWith(
          'https://service.com/cb?amount=250000000',
          expect.any(Object),
        );
      });
    });

    describe('server errors', () => {
      it('should throw on non-OK HTTP status', async () => {
        mockFetch.mockResolvedValue(createMockFetchResponse({}, false, 503));

        await expect(
          lnurlService.callLnurlPay({
            payParams: makePayParams(),
            amountSatoshis: COFFEE_AMOUNT,
          }),
        ).rejects.toMatchObject({ failure: LnurlFailure.InvoiceRetrieval });
      });

      it("should pass the service's own reason through as the detail", async () => {
        const reason = 'Amount too low';
        mockFetch.mockResolvedValue(createMockFetchResponse(createMockErrorJson(reason)));

        await expect(
          lnurlService.callLnurlPay({
            payParams: makePayParams(),
            amountSatoshis: COFFEE_AMOUNT,
          }),
        ).rejects.toMatchObject({
          constructor: LnurlException,
          failure: LnurlFailure.ServiceRejected,
          message: reason,
        });
      });

      it('should throw with default message when error reason is missing', async () => {
        mockFetch.mockResolvedValue(createMockFetchResponse({ status: 'ERROR' }));

        await expect(
          lnurlService.callLnurlPay({
            payParams: makePayParams(),
            amountSatoshis: COFFEE_AMOUNT,
          }),
        ).rejects.toMatchObject({ failure: LnurlFailure.ServiceRejected });
      });
    });

    describe('invoice validation', () => {
      it('should throw when response has no invoice', async () => {
        mockFetch.mockResolvedValue(createMockFetchResponse({ pr: undefined }));

        await expect(
          lnurlService.callLnurlPay({
            payParams: makePayParams(),
            amountSatoshis: COFFEE_AMOUNT,
          }),
        ).rejects.toMatchObject({ failure: LnurlFailure.InvoiceRetrieval });
      });

      it('should throw when the invoice names no amount', async () => {
        mockFetch.mockResolvedValue(coffeeResponse({ pr: BOLT11_NO_AMOUNT.value }));

        await expect(
          lnurlService.callLnurlPay({
            payParams: makePayParams(),
            amountSatoshis: COFFEE_AMOUNT,
          }),
        ).rejects.toMatchObject({ failure: LnurlFailure.InvoiceMismatch });
      });
    });

    describe('invoice binding', () => {
      it.each<[string, string, number, LnurlFailure | null]>([
        [
          'a fresh mainnet invoice for the exact amount',
          BOLT11_2500U.value,
          BOLT11_SPEC_TIMESTAMP,
          null,
        ],
        [
          'an invoice still inside the clock grace',
          BOLT11_2500U.value,
          COFFEE_EXPIRES_AT + EXPIRY_GRACE_SECONDS,
          null,
        ],
        [
          'a testnet invoice',
          coffeeWithPrefix('lntb2500u'),
          BOLT11_SPEC_TIMESTAMP,
          LnurlFailure.InvoiceMismatch,
        ],
        [
          'a signet invoice',
          coffeeWithPrefix('lntbs2500u'),
          BOLT11_SPEC_TIMESTAMP,
          LnurlFailure.InvoiceMismatch,
        ],
        [
          'a regtest invoice',
          coffeeWithPrefix('lnbcrt2500u'),
          BOLT11_SPEC_TIMESTAMP,
          LnurlFailure.InvoiceMismatch,
        ],
        [
          'an invoice expired past the clock grace',
          BOLT11_2500U.value,
          COFFEE_EXPIRES_AT + EXPIRY_GRACE_SECONDS + 1,
          LnurlFailure.InvoiceMismatch,
        ],
        [
          'an invoice 1 msat over the amount',
          coffeeWithPrefix('lnbc2500000010p'),
          BOLT11_SPEC_TIMESTAMP,
          LnurlFailure.InvoiceMismatch,
        ],
        [
          'an invoice 1 msat under the amount',
          coffeeWithPrefix('lnbc2499999990p'),
          BOLT11_SPEC_TIMESTAMP,
          LnurlFailure.InvoiceMismatch,
        ],
        [
          'an invoice that does not decode',
          MOCK_BOLT11_INVOICE,
          BOLT11_SPEC_TIMESTAMP,
          LnurlFailure.InvoiceMismatch,
        ],
      ])('%s', async (_case, invoice, nowSeconds, expectedFailure) => {
        jest.setSystemTime(nowSeconds * 1_000);
        mockFetch.mockResolvedValue(coffeeResponse({ pr: invoice }));

        const pay = lnurlService.callLnurlPay({
          payParams: makePayParams(),
          amountSatoshis: COFFEE_AMOUNT,
        });

        if (expectedFailure === null) {
          await expect(pay).resolves.toMatchObject({ pr: invoice });
        } else {
          await expect(pay).rejects.toMatchObject({ failure: expectedFailure });
        }
      });
    });

    it.each(DISALLOWED_CALLBACKS)(
      'should refuse to call a callback that is %s',
      async (_case, callback) => {
        await expect(
          lnurlService.callLnurlPay({
            payParams: makePayParams(callback),
            amountSatoshis: COFFEE_AMOUNT,
          }),
        ).rejects.toMatchObject({ failure: LnurlFailure.InsecureCallback });
        expect(mockFetch).not.toHaveBeenCalled();
      },
    );

    describe('missing callback', () => {
      it('should throw when payParams.callback is missing', async () => {
        const params = makePayParams();
        (params as Record<string, unknown>).callback = undefined;

        await expect(
          lnurlService.callLnurlPay({
            payParams: params,
            amountSatoshis: COFFEE_AMOUNT,
          }),
        ).rejects.toMatchObject({ failure: LnurlFailure.InvoiceRetrieval });
      });
    });

    describe('success action passthrough', () => {
      it('should return successAction alongside invoice when callback provides it', async () => {
        mockFetch.mockResolvedValue(
          coffeeResponse({
            successAction: {
              tag: 'url',
              url: 'https://example.com/receipt',
              description: 'View receipt',
              message: null,
            },
          }),
        );

        const result = await lnurlService.callLnurlPay({
          payParams: makePayParams(),
          amountSatoshis: COFFEE_AMOUNT,
        });

        expect(result.pr).toBe(BOLT11_2500U.value);
        expect(result.successAction).toEqual({
          tag: 'url',
          url: 'https://example.com/receipt',
          description: 'View receipt',
          message: null,
        });
      });
    });

    describe('LUD-12 comment forwarding', () => {
      it('should append comment query parameter when provider advertises commentAllowed > 0', async () => {
        mockFetch.mockResolvedValue(coffeeResponse());

        await lnurlService.callLnurlPay({
          payParams: makePayParams('https://service.com/callback', 280),
          amountSatoshis: COFFEE_AMOUNT,
          comment: 'hello',
        });

        expect(mockFetch).toHaveBeenCalledWith(
          'https://service.com/callback?amount=250000000&comment=hello',
          expect.any(Object),
        );
      });

      it('should URL-encode the comment so special characters survive the round-trip', async () => {
        mockFetch.mockResolvedValue(coffeeResponse());

        await lnurlService.callLnurlPay({
          payParams: makePayParams('https://service.com/callback', 280),
          amountSatoshis: COFFEE_AMOUNT,
          comment: 'hello world & friends',
        });

        // encodeURIComponent uses RFC 3986 percent-encoding: space → '%20', '&' → '%26'.
        expect(mockFetch).toHaveBeenCalledWith(
          'https://service.com/callback?amount=250000000&comment=hello%20world%20%26%20friends',
          expect.any(Object),
        );
      });

      it('should truncate the comment to the provider-advertised commentAllowed', async () => {
        mockFetch.mockResolvedValue(coffeeResponse());

        await lnurlService.callLnurlPay({
          payParams: makePayParams('https://service.com/callback', 5),
          amountSatoshis: COFFEE_AMOUNT,
          comment: 'hello world',
        });

        expect(mockFetch).toHaveBeenCalledWith(
          'https://service.com/callback?amount=250000000&comment=hello',
          expect.any(Object),
        );
      });

      it('should omit the comment param when commentAllowed is 0 or absent', async () => {
        mockFetch.mockResolvedValue(coffeeResponse());

        await lnurlService.callLnurlPay({
          payParams: makePayParams('https://service.com/callback'),
          amountSatoshis: COFFEE_AMOUNT,
          comment: 'hello',
        });

        expect(mockFetch).toHaveBeenCalledWith(
          'https://service.com/callback?amount=250000000',
          expect.any(Object),
        );
      });

      it('should omit the comment param for whitespace-only input', async () => {
        mockFetch.mockResolvedValue(coffeeResponse());

        await lnurlService.callLnurlPay({
          payParams: makePayParams('https://service.com/callback', 280),
          amountSatoshis: COFFEE_AMOUNT,
          comment: '   ',
        });

        expect(mockFetch).toHaveBeenCalledWith(
          'https://service.com/callback?amount=250000000',
          expect.any(Object),
        );
      });

      it('should omit the comment param when caller omits the argument', async () => {
        mockFetch.mockResolvedValue(coffeeResponse());

        await lnurlService.callLnurlPay({
          payParams: makePayParams('https://service.com/callback', 280),
          amountSatoshis: COFFEE_AMOUNT,
        });

        expect(mockFetch).toHaveBeenCalledWith(
          'https://service.com/callback?amount=250000000',
          expect.any(Object),
        );
      });
    });
  });

  // ============================================================================
  // callLnurlWithdraw
  // ============================================================================

  describe('callLnurlWithdraw', () => {
    const withdrawParams = {
      tag: 'withdrawRequest',
      callback: 'https://service.com/withdraw/callback?session=abc',
      k1: 'single-use-token',
      minWithdrawable: 1_000_000,
      maxWithdrawable: 10_000_000,
      defaultDescription: null,
      minWithdrawableSats: 1_000,
      maxWithdrawableSats: 10_000,
      isFixedAmount: false,
    };

    it('should append k1 and pr to the callback, preserving its existing query', async () => {
      mockFetch.mockResolvedValue(createMockFetchResponse({ status: 'OK' }));

      await lnurlService.callLnurlWithdraw({ withdrawParams, invoice: MOCK_BOLT11_INVOICE });

      const calledUrl = new URL(mockFetch.mock.calls[0][0]);
      expect(calledUrl.searchParams.get('session')).toBe('abc');
      expect(calledUrl.searchParams.get('k1')).toBe('single-use-token');
      expect(calledUrl.searchParams.get('pr')).toBe(MOCK_BOLT11_INVOICE);
    });

    it("should pass the service's own reason through as the detail", async () => {
      const reason = 'Voucher already claimed';
      mockFetch.mockResolvedValue(createMockFetchResponse(createMockErrorJson(reason), false, 400));

      await expect(
        lnurlService.callLnurlWithdraw({ withdrawParams, invoice: MOCK_BOLT11_INVOICE }),
      ).rejects.toMatchObject({
        constructor: LnurlException,
        failure: LnurlFailure.ServiceRejected,
        message: reason,
      });
    });

    it('should throw on a non-2xx response with no parseable body', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 502,
        json: jest.fn().mockRejectedValue(new Error('not json')),
      } as unknown as Response);

      await expect(
        lnurlService.callLnurlWithdraw({ withdrawParams, invoice: MOCK_BOLT11_INVOICE }),
      ).rejects.toMatchObject({ failure: LnurlFailure.WithdrawFailed });
    });

    it.each(DISALLOWED_CALLBACKS)(
      'should refuse to call a callback that is %s',
      async (_case, callback) => {
        await expect(
          lnurlService.callLnurlWithdraw({
            withdrawParams: { ...withdrawParams, callback },
            invoice: MOCK_BOLT11_INVOICE,
          }),
        ).rejects.toMatchObject({ failure: LnurlFailure.InsecureCallback });
        expect(mockFetch).not.toHaveBeenCalled();
      },
    );

    it('should resolve on timeout, since slow withdraw services still pay', async () => {
      const abortError = new Error('Aborted');
      abortError.name = 'AbortError';
      mockFetch.mockRejectedValue(abortError);

      await expect(
        lnurlService.callLnurlWithdraw({ withdrawParams, invoice: MOCK_BOLT11_INVOICE }),
      ).resolves.toBeUndefined();
    });
  });

  // ============================================================================
  // resolveAddress
  // ============================================================================

  describe('resolveAddress', () => {
    it.each([
      ['a lightning address', VALID_LN_ADDRESS_1, WELLKNOWN_URL_1],
      ['a lightning address padded with whitespace', `  ${VALID_LN_ADDRESS_1}  `, WELLKNOWN_URL_1],
      ['a bech32 LNURL', VALID_LNURL_BECH32_1, VALID_LNURL_DECODED_URL_1],
      ['an LUD-17 pay URL', LUD17_PAY_URL, 'https://service.com/pay'],
    ])('fetches the pay request behind %s', async (_case, input, url) => {
      mockFetch.mockResolvedValue(createMockFetchResponse(createMockPayRequestJson()));

      const result = await lnurlService.resolveAddress(input);

      expect(result.kind).toBe('pay');
      expect(mockFetch).toHaveBeenCalledWith(url, expect.any(Object));
    });

    it('never logs the URL a bech32 LNURL decodes to', async () => {
      logger.clearHistory();
      mockFetch.mockResolvedValue(createMockFetchResponse(createMockPayRequestJson()));

      await lnurlService.resolveAddress(VALID_LNURL_BECH32_1);

      expect(logger.getHistory()).not.toContain(VALID_LNURL_DECODED_URL_1);
    });

    it.each([
      ['an LNURL that is not valid bech32', 'lnurl1invalidbech32data'],
      ['a lightning address with no domain', 'user@'],
      ['unrecognised text', 'random-string'],
    ])('returns an error for %s without fetching', async (_case, input) => {
      const result = await lnurlService.resolveAddress(input);

      expect(expectLnurlError(result).failure).toBe(LnurlFailure.NotLnurl);
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });
});
