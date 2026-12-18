jest.mock('../../src/services/connectivity/ConnectivityService', () => {
  const getIsConnected = jest.fn(() => true);
  return { connectivityService: { getIsConnected, isKnownOffline: () => !getIsConnected() } };
});

jest.mock('../../src/services/appService', () => ({
  appService: {
    getCurrentWallet: jest.fn(),
    getBitcoinNetwork: jest.fn(),
    getLiquidNetwork: jest.fn(),
    addWalletSamRockLink: jest.fn(),
    markWalletCreatedFor: jest.fn(),
  },
}));

import { appService } from '../../src/services/appService';
import type { ErrorLocalizationContext } from '../../src/services/errors/LocalizableError';
import { SamRockService } from '../../src/services/samrock/SamRockService';
import {
  SAMROCK_DETAIL_MAX_CHARS,
  SamRockError,
  formatSamRockServerDetail,
  type SamRockErrorReason,
  type SamRockRetry,
} from '../../src/services/samrock/samRockErrors';
import type { SamRockHttpRequest, SamRockRail } from '../../src/services/samrock/samRockLink';
import { SAMROCK_LINKS_MAX, mergeSamRockLink } from '../../src/services/samrock/samRockLinkRecords';
import {
  assertDescriptorsBelongTo,
  buildSamRockPayload,
  readDescriptorFingerprint,
} from '../../src/services/samrock/samRockPayload';
import {
  SAMROCK_SUBMIT_TIMEOUT_MS,
  parseSamRockResponse,
  submitSamRock,
} from '../../src/services/samrock/samRockSubmit';
import { connectivityService } from '../../src/services/connectivity/ConnectivityService';
import { NetworkUnavailableError } from '../../src/services/errors/NetworkUnavailableError';
import { logger } from '../../src/utils/logger';

const HOST = 'btcpay.example.com';
const OTP = 'AbCd1234_-EfGh';
const BTC_DESCRIPTOR = "wpkh([a1b2c3d4/84'/0'/0']xpub6FakeBitcoinKey/0/*)#aaaaaaaa";

const ctx: ErrorLocalizationContext = {
  t: ((key: string, options?: { host?: string }) =>
    options?.host ? `${key}<${options.host}>` : key) as unknown as ErrorLocalizationContext['t'],
  formatCrypto: () => '',
};

const originalFetch = global.fetch;

const WALLET_ID = 'a1b2c3d4';
const LBTC_DESCRIPTOR =
  "ct(slip77(00ff),elsh(wpkh([A1B2C3D4/49'/1776'/0']xpub6FakeLiquidKey/0/*)))#bbbbbbbb";

const thrown = (run: () => unknown): SamRockError => {
  try {
    run();
  } catch (error) {
    if (error instanceof SamRockError) {
      return error;
    }
  }
  throw new Error('expected a SamRockError');
};

const UPLOAD_URL = `https://${HOST}/plugins/StoreId123/samrock/protocol?otp=${OTP}`;
const ALL_RAILS: SamRockRail[] = ['btc', 'lbtc', 'btcln'];
const RTL_OVERRIDE = String.fromCharCode(0x202e);
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);

const request = (rails: SamRockRail[]): SamRockHttpRequest => ({
  transport: 'http',
  host: HOST,
  rails,
  uploadUrl: UPLOAD_URL,
});

const rail = (success: boolean, message: string | null = null, error: string | null = null) => ({
  success,
  message,
  error,
});
const body = (success: boolean, results: Record<string, unknown>) =>
  JSON.stringify({ success, message: 'Wallet setup.', result: { results } });

const SUCCESS_BODY = body(true, { BTC: rail(true), LBTC: rail(true), BTC_LN: rail(true) });
const PARTIAL_BODY = body(false, {
  BTC: rail(true),
  LBTC: rail(true),
  BTC_LN: rail(false, 'Failed to import wallet.', 'wallet has the same credentials'),
});
const LEGACY_BODY = body(true, {
  BTC: { success: true, message: null, exception: null },
  BTC_LN: {
    success: false,
    message: null,
    exception: { ClassName: 'RpcException', Message: 'import failed for xpub6EchoedByServer' },
  },
});
// pay.aqua.net's answer to a setup it completed.
const AQUA_PAY_BODY = '{"ok":true,"fingerprint":"VJL...m7hg"}';

const respond = (status: number, bodyText: string, url = UPLOAD_URL) => {
  global.fetch = jest
    .fn()
    .mockResolvedValue({ status, url, text: async () => bodyText }) as unknown as typeof fetch;
};
const fetchMock = () => global.fetch as unknown as jest.Mock;
const sentJsonFields = () => (fetchMock().mock.calls[0][1].body as FormData).getAll('json');

const caught = async (promise: Promise<unknown>): Promise<SamRockError> => {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof SamRockError)) {
    throw new Error('expected a SamRockError');
  }
  return error;
};

beforeEach(() => {
  logger.clearHistory();
  for (const method of ['log', 'warn', 'error', 'debug'] as const) {
    jest.spyOn(console, method).mockImplementation(() => undefined);
  }
});

afterEach(() => {
  const history = logger.getHistory();
  for (const secret of [OTP, HOST, 'xpub6', 'slip77']) {
    expect(history).not.toContain(secret);
  }
  // A setTimeout spy has to be restored while the fake clock is still installed, or
  // restoreAllMocks puts the clock's setTimeout back over the real one.
  jest.restoreAllMocks();
  jest.useRealTimers();
  global.fetch = originalFetch;
});

describe('SamRockError', () => {
  it.each<[SamRockErrorReason, SamRockRetry, string]>([
    ['missingWalletData', 'inPlace', 'samRockErrorMissingWalletData'],
    ['rateLimited', 'inPlace', 'samRockErrorRateLimited'],
    ['ambiguous', 'inPlace', 'samRockErrorAmbiguous'],
    ['otpExpired', 'rescan', 'samRockErrorOtpExpired'],
    ['setupRejected', 'rescan', 'samRockErrorSetupRejected'],
    ['serverRejected', 'rescan', 'samRockErrorServerRejected'],
  ])('%s retries %s and speaks through %s', (reason, retry, headlineKey) => {
    const error = new SamRockError(reason);

    expect(error.retry).toBe(retry);
    expect(error.toLocalizedMessage(ctx)).toBe(headlineKey);
    expect(error.toLocalizedDetail(ctx)).toBeUndefined();
  });

  it('prefixes server text with its host and leaves client detail bare', () => {
    expect(new SamRockError('serverRejected', 'HTTP 400').toLocalizedDetail(ctx)).toBe('HTTP 400');
    expect(new SamRockError('setupRejected', 'BTC: nope', HOST).toLocalizedDetail(ctx)).toBe(
      `samRockMessageFromHost<${HOST}>\nBTC: nope`,
    );
  });

  it('caps the whole Details block', () => {
    const detail = formatSamRockServerDetail(ctx.t, 'h'.repeat(253), 'x'.repeat(300));

    expect(detail).toHaveLength(SAMROCK_DETAIL_MAX_CHARS);
    expect(detail.endsWith('…')).toBe(true);
  });

  it('keeps server text and host out of anything a logger can serialise', () => {
    const error = new SamRockError('setupRejected', BTC_DESCRIPTOR, HOST);
    logger.error('SamRockTest', 'a careless catch block', error);

    expect(JSON.stringify(error)).toBe('{"name":"SamRockError","reason":"setupRejected"}');
    expect(error.message).toBe('SamRock setup failed: setupRejected');
  });
});

describe('buildSamRockPayload', () => {
  const both = { btc: BTC_DESCRIPTOR, lbtc: LBTC_DESCRIPTOR };

  it.each<[string, SamRockRail[], object]>([
    ['btc only', ['btc'], { version: '1.0', BTC: { Descriptor: BTC_DESCRIPTOR } }],
    ['liquid only', ['lbtc'], { version: '1.0', LBTC: { Descriptor: LBTC_DESCRIPTOR } }],
    [
      'lightning only embeds the Liquid descriptor',
      ['btcln'],
      { version: '1.0', 'BTC-LN': { Type: 'boltz', LBTC: { Descriptor: LBTC_DESCRIPTOR } } },
    ],
    [
      'all rails, in wire order whatever the request order',
      ['btcln', 'lbtc', 'btc'],
      {
        version: '1.0',
        BTC: { Descriptor: BTC_DESCRIPTOR },
        LBTC: { Descriptor: LBTC_DESCRIPTOR },
        'BTC-LN': { Type: 'boltz', LBTC: { Descriptor: LBTC_DESCRIPTOR } },
      },
    ],
  ])('%s', (_name, rails, expected) => {
    expect(JSON.stringify(buildSamRockPayload(both, rails))).toBe(JSON.stringify(expected));
  });

  it.each<[string, SamRockRail[], { btc?: string; lbtc?: string }]>([
    ['btc without a Bitcoin descriptor', ['btc'], { lbtc: LBTC_DESCRIPTOR }],
    ['lightning without a Liquid descriptor', ['btcln'], { btc: BTC_DESCRIPTOR }],
    ['an empty descriptor', ['lbtc'], { lbtc: '' }],
  ])('refuses %s instead of sending fewer rails', (_name, rails, descriptors) => {
    expect(thrown(() => buildSamRockPayload(descriptors, rails)).reason).toBe('missingWalletData');
  });
});

describe('descriptor fingerprint', () => {
  it('reads the key origin of both descriptor shapes, lowercased', () => {
    expect(readDescriptorFingerprint(BTC_DESCRIPTOR)).toBe('a1b2c3d4');
    expect(readDescriptorFingerprint(LBTC_DESCRIPTOR)).toBe('a1b2c3d4');
    expect(readDescriptorFingerprint('wpkh(xpub6NoOrigin/0/*)')).toBeUndefined();
  });

  it('accepts descriptors of the target wallet, case-insensitively', () => {
    expect(() =>
      assertDescriptorsBelongTo('A1B2C3D4', { btc: BTC_DESCRIPTOR, lbtc: LBTC_DESCRIPTOR }),
    ).not.toThrow();
    expect(() => assertDescriptorsBelongTo(WALLET_ID, { lbtc: LBTC_DESCRIPTOR })).not.toThrow();
  });

  it.each<[string, { btc?: string; lbtc?: string }]>([
    ['another wallet', { btc: BTC_DESCRIPTOR.replace('a1b2c3d4', 'ffffffff') }],
    ['a descriptor with no key origin', { lbtc: 'ct(slip77(00ff),elsh(wpkh(xpub6NoOrigin/0/*)))' }],
  ])('rejects %s', (_name, descriptors) => {
    expect(thrown(() => assertDescriptorsBelongTo(WALLET_ID, descriptors)).reason).toBe(
      'missingWalletData',
    );
  });
});

describe('parseSamRockResponse', () => {
  it('reports success with the requested rails (plugin 1.1.x)', () => {
    expect(parseSamRockResponse(200, SUCCESS_BODY, ALL_RAILS, HOST)).toEqual({
      kind: 'success',
      rails: ALL_RAILS,
    });
  });

  it("reads AQUA Pay's ok:true as success for every requested rail", () => {
    expect(parseSamRockResponse(200, AQUA_PAY_BODY, ALL_RAILS, HOST)).toEqual({
      kind: 'success',
      rails: ALL_RAILS,
    });
  });

  it('reads a PascalCase envelope', () => {
    const pascal = JSON.stringify({
      Success: true,
      Result: { Results: { BTC: { Success: true } } },
    });

    expect(parseSamRockResponse(200, pascal, ['btc'], HOST)).toEqual({
      kind: 'success',
      rails: ['btc'],
    });
  });

  it('reports a partial setup with error preferred over message (plugin 1.1.x)', () => {
    expect(parseSamRockResponse(200, PARTIAL_BODY, ALL_RAILS, HOST)).toEqual({
      kind: 'partial',
      succeeded: ['btc', 'lbtc'],
      failedDetail: 'BTC_LN: wallet has the same credentials',
    });
  });

  it('does not count a requested rail the server never mentions', () => {
    const silent = body(true, { BTC: rail(true), LBTC: rail(true) });

    expect(parseSamRockResponse(200, silent, ALL_RAILS, HOST)).toEqual({
      kind: 'partial',
      succeeded: ['btc', 'lbtc'],
      failedDetail: '',
    });
  });

  it('does not cut a server emoji in half at the cap', () => {
    const line = `${'x'.repeat(SAMROCK_DETAIL_MAX_CHARS - 'LBTC: '.length - 1)}😀`;
    const outcome = parseSamRockResponse(
      200,
      body(false, { BTC: rail(true), LBTC: rail(false, line) }),
      ['btc', 'lbtc'],
      HOST,
    );
    const detail = outcome.kind === 'partial' ? outcome.failedDetail : '';

    expect(detail.length).toBe(SAMROCK_DETAIL_MAX_CHARS - 1);
    expect(/[\uD800-\uDBFF]$/.test(detail)).toBe(false);
  });

  it('does not trust the hard-coded success:true of plugins up to 1.0.4', () => {
    expect(parseSamRockResponse(200, LEGACY_BODY, ['btc', 'btcln'], HOST)).toEqual({
      kind: 'partial',
      succeeded: ['btc'],
      failedDetail: 'BTC_LN',
    });
  });

  it('strips control and bidi characters from server text and caps it', () => {
    const hostile = body(false, {
      BTC: rail(true),
      LBTC: rail(
        false,
        `line one\r\nline${RTL_OVERRIDE} two${ZERO_WIDTH_SPACE} ${'x'.repeat(400)}`,
      ),
    });
    const outcome = parseSamRockResponse(200, hostile, ['btc', 'lbtc'], HOST);

    expect(outcome.kind).toBe('partial');
    const detail = outcome.kind === 'partial' ? outcome.failedDetail : '';
    expect(detail.startsWith('LBTC: line one line two xxx')).toBe(true);
    expect(detail.length).toBeLessThanOrEqual(SAMROCK_DETAIL_MAX_CHARS);
  });

  it.each<[string, number, string, SamRockErrorReason, string | undefined]>([
    ['success:true with empty results', 200, body(true, {}), 'setupRejected', undefined],
    [
      'every rail failed',
      200,
      body(false, { BTC: rail(false, 'BTC is not supported on this server') }),
      'setupRejected',
      `samRockMessageFromHost<${HOST}>\nBTC: BTC is not supported on this server`,
    ],
    [
      'a result key inherited from Object.prototype',
      200,
      body(false, { constructor: rail(true), BTC: rail(false, 'nope') }),
      'setupRejected',
      `samRockMessageFromHost<${HOST}>\nBTC: nope`,
    ],
    ['garbage 200', 200, '<html>captive portal</html>', 'ambiguous', 'unreadable response'],
    ['a 200 without results', 200, '{"success":true}', 'ambiguous', 'unreadable response'],
    [
      'an ok that is not the boolean true',
      200,
      '{"ok":"false"}',
      'ambiguous',
      'unreadable response',
    ],
    [
      '404',
      404,
      '{"success":false,"message":"OTP not found or expired."}',
      'otpExpired',
      'HTTP 404',
    ],
    ['bodyless 400', 400, '', 'serverRejected', 'HTTP 400'],
    ['403 from a proxy', 403, '<html>forbidden</html>', 'serverRejected', 'HTTP 403'],
    ['429', 429, '', 'rateLimited', 'HTTP 429'],
    ['500', 500, 'Internal Server Error', 'ambiguous', 'HTTP 500'],
    ['504 from a proxy', 504, '', 'ambiguous', 'HTTP 504'],
  ])('%s', (_name, status, bodyText, reason, detail) => {
    const error = thrown(() => parseSamRockResponse(status, bodyText, ALL_RAILS, HOST));

    expect(error.reason).toBe(reason);
    expect(error.toLocalizedDetail(ctx)).toBe(detail);
  });
});

describe('submitSamRock', () => {
  it('POSTs one multipart form field without cookies and clears its 60 s timer', async () => {
    jest.useFakeTimers();
    const setTimeoutSpy = jest.spyOn(global, 'setTimeout');
    respond(200, SUCCESS_BODY);
    const payload = buildSamRockPayload({ btc: BTC_DESCRIPTOR }, ['btc']);

    await expect(submitSamRock(request(['btc']), payload)).resolves.toEqual({
      kind: 'success',
      rails: ['btc'],
    });

    const [url, init] = fetchMock().mock.calls[0];
    expect(url).toBe(UPLOAD_URL);
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit' });
    expect(init).not.toHaveProperty('headers');
    expect(sentJsonFields()).toEqual([
      `{"version":"1.0","BTC":{"Descriptor":"wpkh([a1b2c3d4/84'/0'/0']xpub6FakeBitcoinKey/0/*)#aaaaaaaa"}}`,
    ]);
    expect(init.signal).toBeDefined();
    expect(SAMROCK_SUBMIT_TIMEOUT_MS).toBe(60000);
    expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), SAMROCK_SUBMIT_TIMEOUT_MS);
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each<[string, () => void, string]>([
    [
      'a timeout',
      () => {
        global.fetch = jest
          .fn()
          .mockRejectedValue(
            Object.assign(new Error('Aborted'), { name: 'AbortError' }),
          ) as unknown as typeof fetch;
      },
      'timeout',
    ],
    [
      'a dropped connection',
      () => {
        global.fetch = jest
          .fn()
          .mockRejectedValue(new TypeError('Network request failed')) as unknown as typeof fetch;
      },
      'no response',
    ],
    [
      'an answer from another origin',
      () =>
        respond(200, SUCCESS_BODY, `https://evil.example/plugins/x/samrock/protocol?otp=${OTP}`),
      'redirected',
    ],
  ])('treats %s as ambiguous and still clears the timer', async (_name, arrange, detail) => {
    jest.useFakeTimers();
    arrange();

    const error = await caught(submitSamRock(request(ALL_RAILS), { version: '1.0' }));

    expect(error.reason).toBe('ambiguous');
    expect(error.toLocalizedDetail(ctx)).toBe(detail);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('says in the log when a response carries no url to check', async () => {
    respond(200, SUCCESS_BODY, '');

    await submitSamRock(request(ALL_RAILS), { version: '1.0' });

    expect(logger.getHistory()).toContain('origin not checked');
  });

  it.each([
    ['an empty response.url', ''],
    ['an upper-case host with the default port', `HTTPS://BTCPAY.EXAMPLE.COM:443/plugins/x`],
  ])('accepts %s as the same origin', async (_name, url) => {
    respond(200, SUCCESS_BODY, url);

    await expect(submitSamRock(request(ALL_RAILS), { version: '1.0' })).resolves.toEqual({
      kind: 'success',
      rails: ALL_RAILS,
    });
  });
});

describe('mergeSamRockLink', () => {
  const link = (host: string, rails: SamRockRail[] = ['btc']) => ({
    host,
    rails,
    linkedAt: '2026-09-21T00:00:00.000Z',
  });

  it('keeps one record per host, newest last, capped', () => {
    expect(mergeSamRockLink(undefined, link('a.example'))).toEqual([link('a.example')]);

    const relinked = mergeSamRockLink(
      [link('a.example'), link('b.example')],
      link('a.example', ALL_RAILS),
    );
    expect(relinked).toEqual([link('b.example'), link('a.example', ALL_RAILS)]);

    const full = Array.from({ length: SAMROCK_LINKS_MAX }, (_, index) => link(`h${index}.example`));
    const capped = mergeSamRockLink(full, link('new.example'));
    expect(capped).toHaveLength(SAMROCK_LINKS_MAX);
    expect(capped[0].host).toBe('h1.example');
    expect(capped[SAMROCK_LINKS_MAX - 1].host).toBe('new.example');
  });
});

describe('SamRockService', () => {
  const service = new SamRockService();
  const mocked = appService as unknown as Record<
    | 'getCurrentWallet'
    | 'getBitcoinNetwork'
    | 'getLiquidNetwork'
    | 'addWalletSamRockLink'
    | 'markWalletCreatedFor',
    jest.Mock
  >;
  const network = (subaccounts: unknown[], loggedIn = true) => ({
    getSubaccounts: jest.fn().mockResolvedValue(subaccounts),
    isLoggedIn: jest.fn().mockReturnValue(loggedIn),
  });
  const BTC_SUBACCOUNTS = [
    { pointer: 0, type: 'p2sh-p2wpkh', name: '', core_descriptors: ['sh(wpkh(legacy))'] },
    { pointer: 1, type: 'p2wpkh', name: '', core_descriptors: [BTC_DESCRIPTOR, 'change'] },
  ];
  const LIQUID_SUBACCOUNTS = [
    { pointer: 0, type: 'p2sh-p2wpkh', name: '', core_descriptors: [LBTC_DESCRIPTOR, 'change'] },
  ];
  let bitcoin: ReturnType<typeof network>;
  let liquid: ReturnType<typeof network>;

  beforeEach(() => {
    bitcoin = network(BTC_SUBACCOUNTS);
    liquid = network(LIQUID_SUBACCOUNTS);
    mocked.getCurrentWallet.mockReset().mockReturnValue({ id: WALLET_ID });
    mocked.getBitcoinNetwork.mockReset().mockImplementation(() => bitcoin);
    mocked.getLiquidNetwork.mockReset().mockImplementation(() => liquid);
    mocked.addWalletSamRockLink.mockReset().mockResolvedValue(undefined);
    mocked.markWalletCreatedFor.mockReset().mockResolvedValue(undefined);
    (connectivityService.getIsConnected as jest.Mock).mockReturnValue(true);
  });

  it('is connected only to the current wallet with both sessions logged in', () => {
    expect(service.isConnectedTo(WALLET_ID)).toBe(true);
    expect(service.isConnectedTo('ffffffff')).toBe(false);

    liquid = network(LIQUID_SUBACCOUNTS, false);
    expect(service.isConnectedTo(WALLET_ID)).toBe(false);
  });

  it('marks a wallet as created for SamRock', async () => {
    await service.markCreatedForSamRock(WALLET_ID);

    expect(mocked.markWalletCreatedFor).toHaveBeenCalledWith(WALLET_ID, 'samrock');
  });

  it('sends only the requested rail and records the link on success', async () => {
    respond(200, body(true, { BTC: rail(true) }));

    await expect(service.completeSetup(request(['btc']), WALLET_ID)).resolves.toEqual({
      kind: 'success',
      rails: ['btc'],
    });

    expect(liquid.getSubaccounts).not.toHaveBeenCalled();
    expect(sentJsonFields()).toEqual([
      JSON.stringify({ version: '1.0', BTC: { Descriptor: BTC_DESCRIPTOR } }),
    ]);
    expect(mocked.addWalletSamRockLink).toHaveBeenCalledWith(WALLET_ID, {
      host: HOST,
      rails: ['btc'],
      linkedAt: expect.any(String),
    });
  });

  it.each<[string, () => void]>([
    ['no subaccounts ([] also means "no session")', () => (bitcoin = network([]))],
    ['no canonical subaccount', () => (bitcoin = network([BTC_SUBACCOUNTS[0]]))],
    [
      'a wallet that is not the connected one',
      () => mocked.getCurrentWallet.mockReturnValue({ id: 'ffffffff' }),
    ],
    [
      'descriptors of another wallet',
      () =>
        (bitcoin = network([
          {
            ...BTC_SUBACCOUNTS[1],
            core_descriptors: [BTC_DESCRIPTOR.replace('a1b2c3d4', 'ffffffff')],
          },
        ])),
    ],
  ])('sends nothing for %s', async (_name, arrange) => {
    respond(200, SUCCESS_BODY);
    arrange();

    const error = await caught(service.completeSetup(request(ALL_RAILS), WALLET_ID));

    expect(error.reason).toBe('missingWalletData');
    expect(global.fetch).not.toHaveBeenCalled();
    expect(mocked.addWalletSamRockLink).not.toHaveBeenCalled();
  });

  it('records the succeeded rails of a partial setup, and survives a failed write', async () => {
    respond(200, PARTIAL_BODY);
    mocked.addWalletSamRockLink.mockRejectedValue(new Error(`keystore rejected ${HOST}`));

    const outcome = await service.completeSetup(request(ALL_RAILS), WALLET_ID);

    expect(outcome.kind).toBe('partial');
    expect(mocked.addWalletSamRockLink).toHaveBeenCalledWith(
      WALLET_ID,
      expect.objectContaining({ rails: ['btc', 'lbtc'] }),
    );
  });

  it('records the requested rails before rethrowing an ambiguous outcome', async () => {
    respond(502, '');

    const error = await caught(service.completeSetup(request(ALL_RAILS), WALLET_ID));

    expect(error.reason).toBe('ambiguous');
    expect(mocked.addWalletSamRockLink).toHaveBeenCalledWith(
      WALLET_ID,
      expect.objectContaining({ host: HOST, rails: ALL_RAILS }),
    );
  });

  it('reports no internet, and records nothing, when the request never left', async () => {
    (connectivityService.getIsConnected as jest.Mock).mockReturnValue(false);
    global.fetch = jest
      .fn()
      .mockRejectedValue(new TypeError('Network request failed')) as unknown as typeof fetch;

    await expect(service.completeSetup(request(ALL_RAILS), WALLET_ID)).rejects.toBeInstanceOf(
      NetworkUnavailableError,
    );
    expect(mocked.addWalletSamRockLink).not.toHaveBeenCalled();
  });

  it.each<[string, number, string, SamRockErrorReason]>([
    ['404', 404, '', 'otpExpired'],
    ['429', 429, '', 'rateLimited'],
    ['400', 400, '', 'serverRejected'],
    [
      'a 200 with no successful rail',
      200,
      body(false, { BTC: rail(false, 'nope') }),
      'setupRejected',
    ],
  ])('records nothing after %s', async (_name, status, bodyText, reason) => {
    respond(status, bodyText);

    const error = await caught(service.completeSetup(request(ALL_RAILS), WALLET_ID));

    expect(error.reason).toBe(reason);
    expect(mocked.addWalletSamRockLink).not.toHaveBeenCalled();
  });
});
