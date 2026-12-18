jest.mock('../../src/services/gdk/NativeGdk', () => ({}));
jest.mock('../../src/services/price/ExchangeRateService', () => ({
  exchangeRateService: { getCurrentRate: jest.fn() },
}));
jest.mock('../../src/services/lightning/LnurlService', () => ({
  lnurlService: { callLnurlPay: jest.fn(), resolveAddress: jest.fn() },
}));
jest.mock('../../src/services/swap/lightning', () => ({ getLnSwapClient: jest.fn() }));
jest.mock('../../src/services/wallet/WalletService', () => ({
  walletService: { getBalance: jest.fn() },
}));

import en from '../../src/i18n/locales/en.json';
import { addressValidatorService } from '../../src/services/address/AddressValidatorService';
import { AddressParseFailureReason } from '../../src/services/address/types';
import type { ErrorLocalizationContext } from '../../src/services/errors/LocalizableError';
import { parseSamRockLink } from '../../src/services/samrock/samRockLink';
import type { SamRockLinkInvalidReason } from '../../src/services/samrock/samRockLink';
import { SamRockError, type SamRockErrorReason } from '../../src/services/samrock/samRockErrors';
import { SAMROCK_RAIL_LABEL_KEYS } from '../../src/services/samrock/samRockRailLabels';
import { submitSamRock } from '../../src/services/samrock/samRockSubmit';
import {
  QrScannerInvalidQrParametersException,
  QrScannerInvalidSamRockLinkException,
} from '../../src/services/scanner/qrscanner/qr.exceptions';
import { qrScannerService } from '../../src/services/scanner/qrscanner/QrScannerService';
import { QrScannerResultType } from '../../src/services/scanner/qrscanner/qr.types';
import { Asset, AssetId } from '../../src/services/wallet/types';
import { logger } from '../../src/utils/logger';

const OTP = 'Zx9Qw8Er7Ty6Ui5Op4As3';
const HOST = 'btcpay.merchant-example.com';
const VALID_LINK = `https://${HOST}/plugins/Hq3sTuVwXyZ9aBcD/samrock/protocol?setup=btc-chain%2Cliquid-chain%2Cbtc-ln&otp=${OTP}`;
const HTTP_LINK = VALID_LINK.replace('https://', 'http://');
const MALFORMED_LINK = `Scan me: ${VALID_LINK}#frag`;
const LINKS: [name: string, link: string][] = [
  ['valid', VALID_LINK],
  ['http', HTTP_LINK],
  ['malformed', MALFORMED_LINK],
];
const PINNED_ASSETS: [label: string, asset: Asset | undefined][] = [
  ['no asset', undefined],
  ['BTC', Asset.fromId(AssetId.BTC)],
  ['L-BTC', Asset.fromId(AssetId.LBTC)],
];

const echoKeys = {
  t: (key: string) => key,
  formatCrypto: () => '',
} as unknown as ErrorLocalizationContext;

const originalFetch = global.fetch;
const fetchMock = jest.fn().mockRejectedValue(new TypeError('Network request failed'));

beforeEach(() => {
  logger.clearHistory();
  fetchMock.mockClear();
  global.fetch = fetchMock as unknown as typeof fetch;
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'debug').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  global.fetch = originalFetch;
});

const expectNothingLeaked = () => {
  const history = logger.getHistory();
  expect(history).not.toContain(OTP);
  expect(history).not.toContain(HOST);
  expect(fetchMock).not.toHaveBeenCalled();
};

describe('SamRock scanner exceptions', () => {
  const reasonRows: [reason: SamRockLinkInvalidReason, messageKey: string][] = [
    ['insecureScheme', 'samRockInsecureLink'],
    ['tooLong', 'samRockInvalidLink'],
    ['unsupportedHost', 'samRockInvalidLink'],
    ['malformed', 'samRockInvalidLink'],
    ['missingOtp', 'samRockInvalidLink'],
    ['unknownRails', 'samRockInvalidLink'],
  ];

  it.each(reasonRows)('invalid link (%s) localises to %s', (reason, messageKey) => {
    const error = new QrScannerInvalidSamRockLinkException(reason);

    expect(error).toBeInstanceOf(QrScannerInvalidQrParametersException);
    expect(error.reason).toBe(reason);
    expect(error.toLocalizedMessage(echoKeys)).toBe(messageKey);
  });

  // `t` inside a LocalizableError is an untyped TFunction, so tsc does not check these keys.
  it('uses keys that exist in en.json', () => {
    expect(Object.keys(en)).toEqual(
      expect.arrayContaining(['samRockInsecureLink', 'samRockInvalidLink']),
    );
  });
});

describe('SamRock link guard in AddressValidatorService.parseInput', () => {
  describe.each(LINKS)('%s link', (_name, link) => {
    it.each(PINNED_ASSETS)(
      'is rejected without being logged or sent (%s)',
      async (_label, asset) => {
        await expect(addressValidatorService.parseInput(link, asset)).resolves.toEqual({
          ok: false,
          reason: AddressParseFailureReason.InvalidAddress,
        });
        expectNothingLeaked();
      },
    );
  });
});

describe('SamRock link interception in QrScannerService.parseQrAddressScan', () => {
  const scanError = async (
    link: string,
    asset?: Asset,
  ): Promise<QrScannerInvalidQrParametersException> => {
    const error: unknown = await qrScannerService
      .parseQrAddressScan(link, asset)
      .catch((caught: unknown) => caught);
    if (!(error instanceof QrScannerInvalidQrParametersException)) {
      throw new Error('expected the scan to be rejected with a scanner exception');
    }
    return error;
  };

  it('turns a valid link into a SAM_ROCK result', async () => {
    const parsed = parseSamRockLink(VALID_LINK);
    if (parsed.kind !== 'ok') {
      throw new Error('fixture link must parse');
    }

    const result = await qrScannerService.parseQrAddressScan(VALID_LINK);

    expect(result).toEqual({ type: QrScannerResultType.SAM_ROCK, request: parsed.request });
    expectNothingLeaked();
  });

  it.each([
    ['http', HTTP_LINK, 'insecureScheme'],
    ['malformed', MALFORMED_LINK, 'malformed'],
  ])('rejects a %s link with its reason', async (_name, link, reason) => {
    const error = await scanError(link);

    expect(error).toBeInstanceOf(QrScannerInvalidSamRockLinkException);
    expect((error as QrScannerInvalidSamRockLinkException).reason).toBe(reason);
    expect(error.message).not.toContain(HOST);
    expectNothingLeaked();
  });

  it('rejects a valid link as a plain invalid QR when an asset is pinned', async () => {
    const error = await scanError(VALID_LINK, Asset.fromId(AssetId.BTC));

    expect(error.name).toBe('QrScannerInvalidQrParametersException');
    expectNothingLeaked();
  });
});

describe('SamRock server text stays out of the log', () => {
  const guardOriginalFetch = global.fetch;

  afterEach(() => {
    global.fetch = guardOriginalFetch;
    jest.restoreAllMocks();
  });

  // Neither `t` inside a LocalizableError nor `ParseKeys` is key-checked by tsc on this tree.
  it('uses headline, host-prefix and rail keys that exist in en.json', () => {
    const reasons: SamRockErrorReason[] = [
      'missingWalletData',
      'rateLimited',
      'ambiguous',
      'otpExpired',
      'setupRejected',
      'serverRejected',
    ];
    const usedKeys = [
      ...reasons.map(reason => new SamRockError(reason).toLocalizedMessage(echoKeys)),
      'samRockMessageFromHost',
      ...Object.values(SAMROCK_RAIL_LABEL_KEYS),
    ];

    expect(Object.keys(en)).toEqual(expect.arrayContaining(usedKeys));
  });

  it('keeps a descriptor echoed in a per-rail message out of logger history', async () => {
    const host = 'btcpay.guard.example';
    const otp = 'GuardOtp_1234-abcd';
    const echoed = "wpkh([a1b2c3d4/84'/0'/0']xpub6EchoedByServer/0/*)";
    const ctx: ErrorLocalizationContext = {
      t: ((key: string) => key) as unknown as ErrorLocalizationContext['t'],
      formatCrypto: () => '',
    };
    for (const method of ['log', 'warn', 'error', 'debug'] as const) {
      jest.spyOn(console, method).mockImplementation(() => undefined);
    }
    logger.clearHistory();
    global.fetch = jest.fn().mockResolvedValue({
      status: 200,
      url: '',
      text: async () =>
        JSON.stringify({
          success: false,
          message: 'Wallet setup failed.',
          result: {
            results: {
              BTC: { success: false, message: `Invalid descriptor ${echoed}`, error: null },
            },
          },
        }),
    }) as unknown as typeof fetch;

    const error: unknown = await submitSamRock(
      {
        transport: 'http',
        host,
        rails: ['btc'],
        uploadUrl: `https://${host}/plugins/Store1/samrock/protocol?otp=${otp}`,
      },
      { version: '1.0', BTC: { Descriptor: echoed } },
    ).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(SamRockError);
    // The habitual catch shape in this codebase hands the error object to the logger.
    logger.error('SamRockGuard', 'setup failed', error);

    const history = logger.getHistory();
    for (const secret of [echoed, 'xpub6', otp, host]) {
      expect(history).not.toContain(secret);
    }
    expect((error as SamRockError).toLocalizedDetail(ctx)).toContain('xpub6EchoedByServer');
  });
});
