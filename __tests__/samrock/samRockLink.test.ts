import {
  ALL_SAMROCK_RAILS,
  looksLikeSamRockLink,
  parseSamRockLink,
  type SamRockLinkInvalidReason,
  type SamRockRail,
} from '../../src/services/samrock/samRockLink';

const OTP = 'AbCdEf0123456789AbCdE';
const STORE = 'Hq3sTuVwXyZ9aBcD';
const BASE = `https://pay.shop.com/plugins/${STORE}/samrock/protocol`;
const UPLOAD_URL = `${BASE}?otp=${OTP}`;
const ALL: SamRockRail[] = ['btc', 'lbtc', 'btcln'];
const CYRILLIC_A = String.fromCharCode(0x0430);

type OkRow = [name: string, input: string, host: string, rails: SamRockRail[], uploadUrl: string];
type InvalidRow = [name: string, input: string, reason: SamRockLinkInvalidReason];

const okRows: OkRow[] = [
  [
    'verbatim server form, comma sent as %2C',
    `${BASE}?setup=btc-chain%2Cliquid-chain%2Cbtc-ln&otp=${OTP}`,
    'pay.shop.com',
    ALL,
    UPLOAD_URL,
  ],
  [
    'mixed-case storeId and OTP survive',
    `${BASE}?setup=btc-chain&otp=${OTP}`,
    'pay.shop.com',
    ['btc'],
    UPLOAD_URL,
  ],
  [
    'root-path install',
    `https://shop.com/btcpay/v2/plugins/${STORE}/samrock/protocol?setup=liquid-chain&otp=${OTP}`,
    'shop.com',
    ['lbtc'],
    `https://shop.com/btcpay/v2/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
  ],
  [
    'README vocabulary, literal commas',
    `${BASE}?setup=btc,lbtc,btcln&otp=${OTP}`,
    'pay.shop.com',
    ALL,
    UPLOAD_URL,
  ],
  [
    'rails come back in canonical order',
    `${BASE}?setup=btc-ln,btc-chain&otp=${OTP}`,
    'pay.shop.com',
    ['btc', 'btcln'],
    UPLOAD_URL,
  ],
  ['setup=all', `${BASE}?setup=all&otp=${OTP}`, 'pay.shop.com', ALL, UPLOAD_URL],
  ['setup absent', `${BASE}?otp=${OTP}`, 'pay.shop.com', ALL, UPLOAD_URL],
  [
    'known + unknown token: unknown ignored',
    `${BASE}?setup=btc-chain%2Cdoge-chain&otp=${OTP}`,
    'pay.shop.com',
    ['btc'],
    UPLOAD_URL,
  ],
  [
    'otp before setup, unrelated pair dropped',
    `${BASE}?otp=${OTP}&utm=1&setup=btc-ln`,
    'pay.shop.com',
    ['btcln'],
    UPLOAD_URL,
  ],
  [
    'upper-case scheme, host and fixed segments are canonicalised',
    `HTTPS://PAY.SHOP.COM/PLUGINS/${STORE}/SAMROCK/PROTOCOL?setup=btc&otp=${OTP}`,
    'pay.shop.com',
    ['btc'],
    UPLOAD_URL,
  ],
  [
    'non-default port kept',
    `https://pay.shop.com:23000/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'pay.shop.com:23000',
    ALL,
    `https://pay.shop.com:23000/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
  ],
  [
    ':443 stripped',
    `https://pay.shop.com:443/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'pay.shop.com',
    ALL,
    UPLOAD_URL,
  ],
  ['trailing slash after protocol', `${BASE}/?otp=${OTP}`, 'pay.shop.com', ALL, UPLOAD_URL],
  ['surrounding whitespace', `  ${BASE}?otp=${OTP}\n`, 'pay.shop.com', ALL, UPLOAD_URL],
  [
    'punycode label shown verbatim',
    `https://xn--py-7kc.shop.com/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'xn--py-7kc.shop.com',
    ALL,
    `https://xn--py-7kc.shop.com/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
  ],
  [
    'canonical dotted-quad IPv4 host accepted unchanged',
    `https://192.168.1.10/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    '192.168.1.10',
    ALL,
    `https://192.168.1.10/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
  ],
  [
    'hex-looking label that is not last stays valid',
    `https://0x7f.example.com/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    '0x7f.example.com',
    ALL,
    `https://0x7f.example.com/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
  ],
  [
    'AQUA Pay form: hyphenated storeId, trailing comma in setup, extra label pair',
    `https://pay.aqua.net/plugins/aqua-pay-web-18/samrock/protocol?setup=btc,lbtc,btcln,&otp=${OTP}&label=AQUA%20Pay`,
    'pay.aqua.net',
    ALL,
    `https://pay.aqua.net/plugins/aqua-pay-web-18/samrock/protocol?otp=${OTP}`,
  ],
];

const invalidRows: InvalidRow[] = [
  [
    'http scheme',
    `http://pay.shop.com/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'insecureScheme',
  ],
  ['fragment', `${BASE}?otp=${OTP}#frag`, 'malformed'],
  ['inner newline', `${BASE}?setup=btc-chain\n&otp=${OTP}`, 'malformed'],
  ['leading prose', `Scan me: ${BASE}?otp=${OTP}`, 'malformed'],
  ['leading prose with a question mark', `Is this the code? ${BASE}?otp=${OTP}`, 'malformed'],
  ['trailing prose', `${BASE}?otp=${OTP} scan this in AQUA`, 'malformed'],
  ['wrapped in another scheme', `lightning:${BASE}?otp=${OTP}`, 'malformed'],
  ['extra path segment', `${BASE}/extra?otp=${OTP}`, 'malformed'],
  [
    'dot segment in the root path',
    `https://pay.shop.com/a/../plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'malformed',
  ],
  [
    'dot segment as storeId',
    `https://pay.shop.com/plugins/../samrock/protocol?otp=${OTP}`,
    'malformed',
  ],
  [
    'percent-encoded storeId',
    `https://pay.shop.com/plugins/S1%2Fadmin/samrock/protocol?otp=${OTP}`,
    'malformed',
  ],
  ['duplicate otp', `${BASE}?otp=${OTP}&otp=${OTP}`, 'malformed'],
  ['malformed percent escape', `${BASE}?setup=%E0%A4%A&otp=${OTP}`, 'malformed'],
  [
    'userinfo',
    `https://pay.shop.com@evil.example/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'unsupportedHost',
  ],
  [
    '%40 in host',
    `https://pay.shop.com%40evil.example/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'unsupportedHost',
  ],
  [
    'backslash in host',
    `https://evil.example\\@pay.shop.com/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'unsupportedHost',
  ],
  [
    'homograph host (Cyrillic a, U+0430)',
    `https://p${CYRILLIC_A}y.shop.com/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'unsupportedHost',
  ],
  [
    'trailing dot',
    `https://pay.shop.com./plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'unsupportedHost',
  ],
  [
    'IPv6 literal',
    `https://[2001:db8::1]:8443/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'unsupportedHost',
  ],
  [
    'port above 65535',
    `https://pay.shop.com:65536/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'unsupportedHost',
  ],
  [
    'port 0',
    `https://pay.shop.com:0/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'unsupportedHost',
  ],
  ['otp too short', `${BASE}?otp=abc`, 'missingOtp'],
  ['otp empty', `${BASE}?setup=all&otp=`, 'missingOtp'],
  ['only unknown tokens', `${BASE}?setup=doge-chain%2Cconstructor&otp=${OTP}`, 'unknownRails'],
  ['empty setup value', `${BASE}?setup=&otp=${OTP}`, 'unknownRails'],
  [
    'numeric last label parses as a single IPv4 integer under WHATWG rules',
    `https://2130706433/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'unsupportedHost',
  ],
  [
    '0x-prefixed last label parses as an IPv4 octet under WHATWG rules',
    `https://0x7f.0.0.1/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'unsupportedHost',
  ],
  [
    'short-form dotted host parses as IPv4 under WHATWG rules',
    `https://127.1/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'unsupportedHost',
  ],
  [
    'numeric last label with a non-numeric first label',
    `https://pay.123/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'unsupportedHost',
  ],
  [
    'dotted quad octet out of range is not canonical IPv4',
    `https://300.1.1.1/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'unsupportedHost',
  ],
  [
    'dotted quad with a leading zero is not canonical IPv4',
    `https://010.0.0.1/plugins/${STORE}/samrock/protocol?otp=${OTP}`,
    'unsupportedHost',
  ],
];

const notSamRockRows: [name: string, input: string][] = [
  ['empty string', ''],
  ['bitcoin address', 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4'],
  ['BIP21 URI', 'bitcoin:bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4?amount=0.001'],
  ['other https link', 'https://pay.shop.com/i/abc?otp=12345678'],
  ['plugin path without an otp pair', `${BASE}?setup=all`],
  [
    'otp pair only before the path marker',
    'https://pay.shop.com/i?otp=12345678&next=/samrock/protocol',
  ],
];

describe('parseSamRockLink', () => {
  it.each(okRows)('ok: %s', (_name, input, host, rails, uploadUrl) => {
    expect(looksLikeSamRockLink(input)).toBe(true);
    expect(parseSamRockLink(input)).toEqual({
      kind: 'ok',
      request: { transport: 'http', host, rails, uploadUrl },
    });
  });

  it.each(invalidRows)('invalid, never notSamRock: %s', (_name, input, reason) => {
    expect(looksLikeSamRockLink(input)).toBe(true);
    expect(parseSamRockLink(input)).toEqual({ kind: 'invalid', reason });
  });

  it.each(notSamRockRows)('notSamRock: %s', (_name, input) => {
    expect(looksLikeSamRockLink(input)).toBe(false);
    expect(parseSamRockLink(input)).toEqual({ kind: 'notSamRock' });
  });

  it('rejects a ~100 KB adversarial link as tooLong within the time budget', () => {
    const adversarial = `https://${'a.'.repeat(20_000)}com${'/plugins/x'.repeat(
      6_000,
    )}/samrock/protocol?otp=${OTP}`;
    expect(adversarial.length).toBeGreaterThan(100_000);

    const startedAt = Date.now();
    const recognised = looksLikeSamRockLink(adversarial);
    const result = parseSamRockLink(adversarial);
    const elapsedMs = Date.now() - startedAt;

    expect(recognised).toBe(true);
    expect(result).toEqual({ kind: 'invalid', reason: 'tooLong' });
    expect(elapsedMs).toBeLessThan(100);
  });

  it('exposes the three rails in canonical order', () => {
    expect(ALL_SAMROCK_RAILS).toEqual(ALL);
  });
});
