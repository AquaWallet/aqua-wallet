// Sources, copied 2026-10-19:
// - BOLT-11: "Examples" and "Examples of Invalid Invoices" of
//   https://github.com/lightning/bolts/blob/master/11-payment-encoding.md. Every example is dated
//   2017, so it reads as expired unless the test pins `now`. The spec's mixed-case invalid example
//   is left out: the wallet lowercases invoices before decoding.
// - LNURL: the uppercase LNURL and its URL are the LUD-01 example,
//   https://github.com/lnurl/luds/blob/luds/01.md; the lowercase bech32 strings were encoded with
//   the bech32 package. MOCK_BOLT11_INVOICE is an opaque string that does not decode; take a real
//   invoice from the BOLT-11 vectors when the decode matters.
import type { Vector } from './addresses';

export const BOLT11_SPEC_TIMESTAMP = 1496314658;
export const BOLT11_SPEC_PAYMENT_HASH =
  '0001020304050607080900010203040506070809000102030405060708090102';

export interface Bolt11Vector extends Vector {
  amountMsat: string | null;
  description: string | null;
  expirySeconds: number | null;
  routeHintChannelIds: readonly (readonly string[])[];
}

const DEFAULT_BOLT11_EXPIRY_SECONDS = 3600;

export const expiresAt = ({ expirySeconds }: Bolt11Vector): number =>
  BOLT11_SPEC_TIMESTAMP + (expirySeconds ?? DEFAULT_BOLT11_EXPIRY_SECONDS);

export const BOLT11_NO_AMOUNT: Bolt11Vector = {
  label: 'donation of any amount',
  value:
    'lnbc1pvjluezsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygspp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdpl2pkx2ctnv5sxxmmwwd5kgetjypeh2ursdae8g6twvus8g6rfwvs8qun0dfjkxaq9qrsgq357wnc5r2ueh7ck6q93dj32dlqnls087fxdwk8qakdyafkq3yap9us6v52vjjsrvywa6rt52cm9r9zqt8r2t7mlcwspyetp5h2tztugp9lfyql',
  amountMsat: null,
  description: 'Please consider supporting this project',
  expirySeconds: null,
  routeHintChannelIds: [],
};

export const BOLT11_2500U: Bolt11Vector = {
  label: '2500u for a cup of coffee within one minute',
  value:
    'lnbc2500u1pvjluezsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygspp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpu9qrsgquk0rl77nj30yxdy8j9vdx85fkpmdla2087ne0xh8nhedh8w27kyke0lp53ut353s06fv3qfegext0eh0ymjpf39tuven09sam30g4vgpfna3rh',
  amountMsat: '250000000',
  description: '1 cup coffee',
  expirySeconds: 60,
  routeHintChannelIds: [],
};

export const BOLT11_ROUTE_HINTS: Bolt11Vector = {
  label: '20m with a fallback address and a two-hop route hint',
  value:
    'lnbc20m1pvjluezsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygspp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqhp58yjmdan79s6qqdhdzgynm4zwqd5d7xmw5fk98klysy043l2ahrqsfpp3qjmp7lwpagxun9pygexvgpjdc4jdj85fr9yq20q82gphp2nflc7jtzrcazrra7wwgzxqc8u7754cdlpfrmccae92qgzqvzq2ps8pqqqqqqpqqqqq9qqqvpeuqafqxu92d8lr6fvg0r5gv0heeeqgcrqlnm6jhphu9y00rrhy4grqszsvpcgpy9qqqqqqgqqqqq7qqzq9qrsgqdfjcdk6w3ak5pca9hwfwfh63zrrz06wwfya0ydlzpgzxkn5xagsqz7x9j4jwe7yj7vaf2k9lqsdk45kts2fd0fkr28am0u4w95tt2nsq76cqw0',
  amountMsat: '2000000000',
  description: null,
  expirySeconds: null,
  routeHintChannelIds: [['0102030405060708', '030405060708090a']],
};

export const VALID_BOLT11_INVOICES: readonly Bolt11Vector[] = [
  BOLT11_NO_AMOUNT,
  BOLT11_2500U,
  {
    label: '2500u with a UTF-8 description',
    value:
      'lnbc2500u1pvjluezsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygspp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdpquwpc4curk03c9wlrswe78q4eyqc7d8d0xqzpu9qrsgqhtjpauu9ur7fw2thcl4y9vfvh4m9wlfyz2gem29g5ghe2aak2pm3ps8fdhtceqsaagty2vph7utlgj48u0ged6a337aewvraedendscp573dxr',
    amountMsat: '250000000',
    description: 'ナンセンス 1杯',
    expirySeconds: 60,
    routeHintChannelIds: [],
  },
  {
    label: '20m with a hashed description',
    value:
      'lnbc20m1pvjluezsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygspp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqhp58yjmdan79s6qqdhdzgynm4zwqd5d7xmw5fk98klysy043l2ahrqs9qrsgq7ea976txfraylvgzuxs8kgcw23ezlrszfnh8r6qtfpr6cxga50aj6txm9rxrydzd06dfeawfk6swupvz4erwnyutnjq7x39ymw6j38gp7ynn44',
    amountMsat: '2000000000',
    description: null,
    expirySeconds: null,
    routeHintChannelIds: [],
  },
  BOLT11_ROUTE_HINTS,
  {
    label: '25m for coffee beans with feature bits 8, 14 and 99',
    value:
      'lnbc25m1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5vdhkven9v5sxyetpdeessp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygs9q5sqqqqqqqqqqqqqqqqsgq2a25dxl5hrntdtn6zvydt7d66hyzsyhqs4wdynavys42xgl6sgx9c4g7me86a27t07mdtfry458rtjr0v92cnmswpsjscgt2vcse3sgpz3uapa',
    amountMsat: '2500000000',
    description: 'coffee beans',
    expirySeconds: null,
    routeHintChannelIds: [],
  },
];

export const INVALID_BOLT11_INVOICES: readonly Vector[] = [
  {
    label: 'bech32 checksum is invalid',
    value:
      'lnbc2500u1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdpquwpc4curk03c9wlrswe78q4eyqc7d8d0xqzpuyk0sg5g70me25alkluzd2x62aysf2pyy8edtjeevuv4p2d5p76r4zkmneet7uvyakky2zr4cusd45tftc9c5fh0nnqpnl2jfll544esqchsrnt',
  },
  {
    label: 'malformed bech32 string with no separator',
    value:
      'pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdpquwpc4curk03c9wlrswe78q4eyqc7d8d0xqzpuyk0sg5g70me25alkluzd2x62aysf2pyy8edtjeevuv4p2d5p76r4zkmneet7uvyakky2zr4cusd45tftc9c5fh0nnqpnl2jfll544esqchsrny',
  },
  {
    label: 'invalid multiplier',
    value:
      'lnbc2500x1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpusp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygs9qrsgqrrzc4cvfue4zp3hggxp47ag7xnrlr8vgcmkjxk3j5jqethnumgkpqp23z9jclu3v0a7e0aruz366e9wqdykw6dxhdzcjjhldxq0w6wgqcnu43j',
  },
  {
    label: 'invalid sub-millisatoshi precision',
    value:
      'lnbc2500000001p1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdq5xysxxatsyp3k7enxv4jsxqzpusp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygs9qrsgq0lzc236j96a95uv0m3umg28gclm5lqxtqqwk32uuk4k6673k6n5kfvx3d2h8s295fad45fdhmusm8sjudfhlf6dcsxmfvkeywmjdkxcp99202x',
  },
];

export interface LnurlVector extends Vector {
  url: string;
}

export const VALID_LNURL_BECH32_1 =
  'lnurl1dp68gurn8ghj7um9wfmxjcm99e3k7mf0v9cxj0m385ekvcenxc6r2cswwzgmc';
export const VALID_LNURL_DECODED_URL_1 = 'https://service.com/api?q=3fc3645b';

export const VALID_LNURL_BECH32_2 =
  'lnurl1dp68gurn8ghj7mrww4exctnxd9shg6npvchxxmmd9akxuatjdskhqcte2v654e';
export const VALID_LNURL_DECODED_URL_2 = 'https://lnurl.fiatjaf.com/lnurl-pay';

export const VALID_LNURLS: readonly LnurlVector[] = [
  {
    label: 'LUD-01 example in uppercase',
    value:
      'LNURL1DP68GURN8GHJ7UM9WFMXJCM99E3K7MF0V9CXJ0M385EKVCENXC6R2C35XVUKXEFCV5MKVV34X5EKZD3EV56NYD3HXQURZEPEXEJXXEPNXSCRVWFNV9NXZCN9XQ6XYEFHVGCXXCMYXYMNSERXFQ5FNS',
    url: 'https://service.com/api?q=3fc3645b439ce8e7f2553a69e5267081d96dcd340693afabe04be7b0ccd178df',
  },
  { label: 'service API endpoint', value: VALID_LNURL_BECH32_1, url: VALID_LNURL_DECODED_URL_1 },
  { label: 'LNURL-pay endpoint', value: VALID_LNURL_BECH32_2, url: VALID_LNURL_DECODED_URL_2 },
];

export const INVALID_LNURLS: readonly Vector[] = [
  {
    label: 'bech32 checksum mismatch',
    value: 'lnurl1dp68gurn8ghj7um9wfmxjcm99e3k7mf0v9cxj0m385ekvcenxc6r2cswwzgmq',
  },
];

export const VALID_LN_ADDRESS_1 = 'user@domain.com';
export const WELLKNOWN_URL_1 = 'https://domain.com/.well-known/lnurlp/user';

export const VALID_LN_ADDRESS_2 = 'satoshi@bitcoin.org';
export const WELLKNOWN_URL_2 = 'https://bitcoin.org/.well-known/lnurlp/satoshi';

export const LUD17_PAY_URL = 'lnurlp://service.com/pay';

export const MOCK_BOLT11_INVOICE =
  'lnbc1000n1pj9npkhpp5qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqdq5xysxxatsyp3k7enxv4js';

export function createMockPayRequestJson(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    tag: 'payRequest',
    callback: 'https://service.com/callback',
    minSendable: 1_000,
    maxSendable: 100_000_000_000,
    metadata: '[["text/plain","Pay to service"]]',
    ...overrides,
  };
}

export function createMockWithdrawRequestJson(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    tag: 'withdrawRequest',
    callback: 'https://service.com/withdraw/callback',
    k1: 'single-use-token',
    minWithdrawable: 1_000_000,
    maxWithdrawable: 10_000_000,
    defaultDescription: 'Redeem your sats',
    ...overrides,
  };
}

export function createMockPayResultJson(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    pr: MOCK_BOLT11_INVOICE,
    successAction: null,
    disposable: false,
    ...overrides,
  };
}

export function createMockErrorJson(reason = 'Something went wrong'): Record<string, unknown> {
  return {
    status: 'ERROR',
    reason,
  };
}

export function createMockFetchResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: jest.fn().mockResolvedValue(body),
  } as unknown as Response;
}
