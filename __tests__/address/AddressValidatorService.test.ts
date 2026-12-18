import * as ecc from '@bitcoinerlab/secp256k1';
import * as bitcoin from 'bitcoinjs-lib';
import {
  AddressValidatorService,
  type AddressValidatorDeps,
} from '../../src/services/address/AddressValidatorService';
import {
  isValidSolanaAddressWithDecode,
  isValidTronAddressWithChecksum,
} from '../../src/services/address/base58AddressValidator';
import {
  Bip21Network,
  decodeBip21,
  encodeBip21,
  stripAddressUri,
} from '../../src/services/address/bip21';
import { invoiceAmountSats, MSATS_PER_SAT } from '../../src/services/address/bolt11';
import {
  AddressParseFailureReason,
  type LnurlPayParams,
  type ParsedAddress,
} from '../../src/services/address/types';
import { LnurlFailure } from '../../src/services/lightning/lnurlErrors';
import { walletService } from '../../src/services/wallet/WalletService';
import { Asset, AssetId, WALLET_ASSET_IDS } from '../../src/services/wallet/types';
import { logger } from '../../src/utils/logger';
import { installFetchStub, type FetchStub } from '../kit/fakes/fetchStub';
import { expectNoSecretsLogged } from '../kit/helpers';
import {
  ALT_USDT_PAYMENT_URIS,
  BITCOIN_P2WPKH,
  INVALID_ALT_USDT_ADDRESSES,
  INVALID_BIP21_URIS,
  INVALID_BITCOIN_ADDRESSES,
  INVALID_LIQUID_ADDRESSES,
  LIQUID_CONFIDENTIAL_P2WPKH,
  VALID_ALT_USDT_ADDRESSES,
  VALID_BIP21_URIS,
  VALID_BITCOIN_ADDRESSES,
  VALID_LIQUID_ADDRESSES,
  altUsdtAddress,
  altUsdtPaymentUri,
  type AltUsdtChain,
  type AltUsdtNetwork,
} from '../kit/vectors/addresses';
import {
  BOLT11_2500U,
  BOLT11_SPEC_PAYMENT_HASH,
  BOLT11_SPEC_TIMESTAMP,
  INVALID_BOLT11_INVOICES,
  VALID_BOLT11_INVOICES,
  VALID_LNURL_BECH32_1,
  VALID_LNURL_DECODED_URL_1,
  VALID_LN_ADDRESS_1,
  WELLKNOWN_URL_1,
  createMockErrorJson,
  createMockPayRequestJson,
  createMockWithdrawRequestJson,
  expiresAt,
} from '../kit/vectors/invoices';

type FakeDeps = {
  [K in keyof AddressValidatorDeps]: jest.Mock<
    ReturnType<AddressValidatorDeps[K]>,
    Parameters<AddressValidatorDeps[K]>
  >;
};

const BTC = Asset.fromId(AssetId.BTC);
const LBTC = Asset.fromId(AssetId.LBTC);
const LIGHTNING = Asset.fromId(AssetId.LIGHTNING);
const LUSDT = Asset.fromId(AssetId.USDT_LIQUID);
const USDT_TRX = Asset.fromId(AssetId.USDT_TRX);
const USDT_BEP = Asset.fromId(AssetId.USDT_BEP);
const DEPIX = Asset.fromId(AssetId.DEPIX);

const brokenAltUsdtAddress = (chain: AltUsdtChain): string => {
  const vector = INVALID_ALT_USDT_ADDRESSES.find(v => v.chain === chain);
  if (!vector) {
    throw new Error(`No invalid ${chain} vector`);
  }
  return vector.value;
};

const BTC_ADDRESS = BITCOIN_P2WPKH.value;
const LIQUID_ADDRESS = LIQUID_CONFIDENTIAL_P2WPKH.value;
const ETH_ADDRESS = altUsdtAddress('ethereum');
const TRON_ADDRESS = altUsdtAddress('tron');
const SOL_ADDRESS = altUsdtAddress('solana');
const L_USDT_HEX = LUSDT.toLiquidId();
const LBTC_HEX = LBTC.toLiquidId();
const UNKNOWN_ASSET_HEX = 'deadbeef'.repeat(8);

const BITCOIN_NETWORKS = {
  bitcoin: ['mainnet', 'testnet'],
  testnet: ['testnet', 'mainnet'],
} as const;
const MAINNET_LIQUID = VALID_LIQUID_ADDRESSES.filter(v => v.network === 'liquid').flatMap(v => [
  { label: v.label, value: v.value },
  { label: `${v.label} without its blinding key`, value: v.unconfidential },
]);

const ALT_USDT_ASSET: Record<AltUsdtChain, AssetId> = {
  ethereum: AssetId.USDT_ETH,
  tron: AssetId.USDT_TRX,
  solana: AssetId.USDT_SOL,
};
const ALL_0X_CHAINS = [AssetId.USDT_ETH, AssetId.USDT_BEP, AssetId.USDT_POL];
const ALT_USDT_NETWORK_ASSET: Record<AltUsdtNetwork, AssetId> = {
  tron: AssetId.USDT_TRX,
  ethereum: AssetId.USDT_ETH,
  bsc: AssetId.USDT_BEP,
  polygon: AssetId.USDT_POL,
};
const ALT_USDT_CANDIDATES: Record<AltUsdtChain, AssetId[]> = {
  ethereum: ALL_0X_CHAINS,
  tron: [AssetId.USDT_TRX],
  solana: [AssetId.USDT_SOL],
};

const COFFEE = BOLT11_2500U;
const COFFEE_AMOUNT = 250_000;
const COFFEE_EXPIRES_AT = expiresAt(COFFEE);

const clockAtUnixSeconds = (seconds: number): void => {
  jest.useFakeTimers({ now: seconds * 1000, doNotFake: ['nextTick', 'setImmediate'] });
};

// Built for this suite: no public BOLT11 vector carries the routing hint Boltz marks its reverse
// swaps with (short_channel_id 0846c900051c0000). 2500u, signed by and routed through key 0x01…01.
const BOLTZ_HINT_INVOICE =
  'lnbc2500u1pvjluezpp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygsdp8vfhkcar6ypkkzemfvvs8ymm4w35kueeqdp5kuaqrzjqvdcf32k0vfxgsyet5ldt246q4jaw8scx3sysx0lnstlt6w4m5rc7zzxeyqq28qqqqqqqqqpqqqqq9qqqvqn6raa2kqgjpwhu2p3h90z5amvwudlhatdqfpgkdv3xt42lw6kkpl596kuyutmvvx93vn6vwvnsml5jve8chpczfg3smuhlcrk6gvjqq6s8jtm';
const BOLTZ_HINT_KEY = Buffer.alloc(32, 1);
const BOLTZ_HINT_AMOUNT = 250_000;

const signAddress = (address: string): string =>
  Buffer.from(
    ecc.signSchnorr(bitcoin.crypto.sha256(Buffer.from(address, 'utf8')), BOLTZ_HINT_KEY),
  ).toString('hex');

const PAY_PARAMS: LnurlPayParams = {
  tag: 'payRequest',
  callback: 'https://pay.example.com/lnurlp/callback',
  minSendable: 1_000,
  maxSendable: 100_000_000,
  metadata: '[["text/plain","Pay to example"]]',
  minSendableSats: 1,
  maxSendableSats: 100_000,
  isFixedAmount: false,
  commentAllowed: 0,
};

const MONEYBADGER_DECODE = /\/api\/v1\/moneybadger\/decode\/$/;
const ZAPPER_QR =
  'http://2.zap.pe?t=6&i=40895:49955:7[34|29.99|11,33n|REF12345|10:10[39|ZAR,38|DillonDev';

let deps: FakeDeps;
let service: AddressValidatorService;
// LNURL and MoneyBadger run for real over this stub; a request nothing scripted fails the test.
let fetchStub: FetchStub;

beforeEach(() => {
  deps = {
    getSpendableLbtc: jest.fn(() => 1_000),
    fetchReverseSwapBip21: jest.fn((_invoice: string) =>
      Promise.reject(new Error('not a reverse swap')),
    ),
  };
  service = new AddressValidatorService(deps);
  fetchStub = installFetchStub();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('on-chain addresses', () => {
  it.each(VALID_BITCOIN_ADDRESSES)(
    'accepts $label only on its own network',
    ({ value, network }) => {
      const [own, other] = BITCOIN_NETWORKS[network];
      expect(service.validateBitcoinAddress(value, own)).toMatchObject({
        isValid: true,
        network: own,
      });
      expect(service.validateBitcoinAddress(value, other).isValid).toBe(false);
      expect(service.validateLiquidAddress(value, own).isValid).toBe(false);
    },
  );

  it.each(INVALID_BITCOIN_ADDRESSES)(
    'rejects the $label case on both Bitcoin networks',
    ({ value }) => {
      expect(service.validateBitcoinAddress(value, 'mainnet')).toEqual({
        isValid: false,
        error: expect.any(String),
      });
      expect(service.validateBitcoinAddress(value, 'testnet').isValid).toBe(false);
    },
  );

  it.each(MAINNET_LIQUID)('accepts $label as Liquid and not as Bitcoin', ({ value }) => {
    expect(service.validateLiquidAddress(value)).toMatchObject({
      isValid: true,
      network: 'mainnet',
    });
    expect(service.validateBitcoinAddress(value).isValid).toBe(false);
  });

  it.each(INVALID_LIQUID_ADDRESSES)('rejects the $label case as Liquid', ({ value }) => {
    expect(service.validateLiquidAddress(value)).toEqual({
      isValid: false,
      error: expect.any(String),
    });
  });

  it.each([
    ['a Liquid address', LIQUID_ADDRESS, 'liquid'],
    ['a Bitcoin address', BTC_ADDRESS, 'bitcoin'],
    ['text that is neither', 'not-an-address', undefined],
  ])('detects the chain of %s', (_case, address, chain) => {
    expect(service.detectChain(address)).toBe(chain);
  });
});

describe('Lightning invoices', () => {
  beforeEach(() => {
    clockAtUnixSeconds(BOLT11_SPEC_TIMESTAMP);
  });

  it.each(VALID_BOLT11_INVOICES)('decodes the $label invoice', vector => {
    const amount =
      vector.amountMsat === null ? undefined : Number(vector.amountMsat) / MSATS_PER_SAT;
    expect(service.validateLightningInvoice(vector.value)).toEqual({
      isValid: true,
      isExpired: false,
      amount,
      description: vector.description ?? undefined,
      timestamp: BOLT11_SPEC_TIMESTAMP,
      expiryDate: expiresAt(vector),
      paymentHash: BOLT11_SPEC_PAYMENT_HASH,
    });
    expect(invoiceAmountSats(vector.value)).toBe(amount);
  });

  it('reports an invoice expired only once its expiry second has passed', async () => {
    jest.setSystemTime(COFFEE_EXPIRES_AT * 1000);
    expect(service.validateLightningInvoice(COFFEE.value).isExpired).toBe(false);
    await expect(service.parseLightningInvoice(COFFEE.value)).resolves.toMatchObject({
      isExpired: false,
    });

    jest.setSystemTime((COFFEE_EXPIRES_AT + 1) * 1000);
    expect(service.validateLightningInvoice(COFFEE.value).isExpired).toBe(true);
    await expect(service.parseLightningInvoice(COFFEE.value)).resolves.toMatchObject({
      isExpired: true,
    });
  });

  it.each([
    ['a lower-case', `lightning:${COFFEE.value}`],
    ['an upper-case', `LIGHTNING:${COFFEE.value.toUpperCase()}`],
  ])('accepts an invoice behind %s lightning: scheme', async (_case, input) => {
    expect(service.validateLightningInvoice(input).isValid).toBe(true);
    expect(service.isLightningInvoice(input)).toBe(true);
    await expect(service.parseLightningInvoice(input)).resolves.toMatchObject({
      address: COFFEE.value,
      amount: COFFEE_AMOUNT,
    });
  });

  it.each([...INVALID_BOLT11_INVOICES, { label: 'plain text', value: 'notaninvoice' }])(
    'rejects the $label case as an invoice',
    async ({ value }) => {
      expect(service.validateLightningInvoice(value)).toEqual({
        isValid: false,
        isExpired: false,
        error: expect.any(String),
      });
      expect(service.isLightningInvoice(value)).toBe(false);
      expect(invoiceAmountSats(value)).toBeUndefined();
      await expect(service.parseLightningInvoice(value)).resolves.toBeNull();
    },
  );

  it.each([
    ['a BOLT11 invoice', COFFEE.value],
    ['a BIP21 URI with an invoice', `bitcoin:${BTC_ADDRESS}?lightning=${COFFEE.value}`],
    ['a lightning address', 'user@domain.com'],
    ['a bech32 LNURL', VALID_LNURL_BECH32_1],
    ['an LUD-17 URL', 'lnurlp://service.com/pay'],
  ])('recognises %s as Lightning', (_case, input) => {
    expect(service.isLightning(input)).toBe(true);
  });

  it.each([
    ['a Bitcoin address', BTC_ADDRESS],
    ['a BIP21 URI without an invoice', `bitcoin:${BTC_ADDRESS}?amount=0.001`],
    ['an e-mail address with no top-level domain', 'support@aqua'],
  ])('does not take %s for Lightning', (_case, input) => {
    expect(service.isLightning(input)).toBe(false);
  });
});

describe('alt-USDt addresses', () => {
  it.each(VALID_ALT_USDT_ADDRESSES)('detects the $label address', ({ value, chain }) => {
    expect(service.detectAltUsdtAsset(value)).toBe(ALT_USDT_ASSET[chain]);
    expect(service.getAmbiguousAltUsdtAssets(value)).toEqual(ALT_USDT_CANDIDATES[chain]);
  });

  it.each([
    ...INVALID_ALT_USDT_ADDRESSES,
    { label: 'unsupported TON', value: `EQ${'A'.repeat(46)}` },
    { label: 'empty', value: '' },
    { label: 'whitespace', value: '   ' },
  ])('detects nothing for the $label case, without throwing', ({ value }) => {
    expect(service.detectAltUsdtAsset(value)).toBeUndefined();
    expect(service.getAmbiguousAltUsdtAssets(value)).toEqual([]);
    expect(isValidTronAddressWithChecksum(value)).toBe(false);
    expect(isValidSolanaAddressWithDecode(value)).toBe(false);
  });

  it('checks a Tron checksum without Buffer.equals, which the React Native polyfill rejects', () => {
    const originalEquals = Buffer.prototype.equals;
    Buffer.prototype.equals = function strictEquals(this: Buffer, other: Uint8Array): boolean {
      if (!Buffer.isBuffer(other)) {
        throw new TypeError('Argument must be a Buffer');
      }
      return originalEquals.call(this, other);
    };
    try {
      expect(isValidTronAddressWithChecksum(TRON_ADDRESS)).toBe(true);
    } finally {
      Buffer.prototype.equals = originalEquals;
    }
  });
});

describe('BIP21 URIs', () => {
  it.each(VALID_BIP21_URIS)('decodes the BIP21 example with $label', vector => {
    expect(decodeBip21(vector.value)).toEqual({
      address: vector.address,
      network: Bip21Network.BITCOIN,
      amount: vector.amount ?? undefined,
      label: vector.uriLabel ?? undefined,
      message: vector.message ?? undefined,
    });
  });

  it.failing.each(INVALID_BIP21_URIS)('refuses the BIP21 example with $label', ({ value }) => {
    expect(decodeBip21(value)).toBeNull();
  });

  it('round-trips every parameter through encode and decode', () => {
    const options = {
      address: LIQUID_ADDRESS,
      network: Bip21Network.LIQUID,
      amount: 123_000_000,
      label: 'Coffee & cake',
      message: 'Table 4',
      lightning: COFFEE.value,
      assetId: L_USDT_HEX,
    };
    expect(decodeBip21(encodeBip21(options))).toEqual(options);
  });

  it.each([
    ['the bare address for BTC without an amount', BTC_ADDRESS, BTC, undefined, BTC_ADDRESS],
    [
      'a bitcoin: URI for BTC with an amount',
      BTC_ADDRESS,
      BTC,
      100_000,
      `bitcoin:${BTC_ADDRESS}?amount=0.001`,
    ],
    [
      'a liquidnetwork: URI with assetid for L-BTC without an amount',
      LIQUID_ADDRESS,
      LBTC,
      undefined,
      `liquidnetwork:${LIQUID_ADDRESS}?assetid=${LBTC_HEX}`,
    ],
    [
      'a liquidnetwork: URI with assetid for L-BTC with an amount',
      LIQUID_ADDRESS,
      LBTC,
      100_000,
      `liquidnetwork:${LIQUID_ADDRESS}?amount=0.001&assetid=${LBTC_HEX}`,
    ],
    [
      'a liquidnetwork: URI with assetid for L-USDt without an amount',
      LIQUID_ADDRESS,
      LUSDT,
      undefined,
      `liquidnetwork:${LIQUID_ADDRESS}?assetid=${L_USDT_HEX}`,
    ],
    [
      'a liquidnetwork: URI with assetid for L-USDt with an amount',
      LIQUID_ADDRESS,
      LUSDT,
      100_000,
      `liquidnetwork:${LIQUID_ADDRESS}?amount=0.001&assetid=${L_USDT_HEX}`,
    ],
    ['nothing for an empty address', '', BTC, 100_000, ''],
  ])('builds %s', (_case, address, asset, amount, expected) => {
    expect(service.createReceiveUri(address, asset, amount)).toBe(expected);
  });

  // The QR always names the asset; GDK also rejects a Liquid URI with an amount and no assetid.
  it.each(
    WALLET_ASSET_IDS.map(id => Asset.fromId(id))
      .filter(asset => asset.isLiquidNetwork())
      .map(asset => [asset.id, asset] as const),
  )('puts the assetid of %s in every receive URI', (_id, asset) => {
    for (const amount of [undefined, 100_000]) {
      const decoded = decodeBip21(service.createReceiveUri(LIQUID_ADDRESS, asset, amount));

      expect(decoded?.assetId).toBe(asset.toLiquidId());
      expect(decoded?.assetId).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it.each([
    [`BITCOIN://${BTC_ADDRESS}?amount=0.001`, BTC_ADDRESS],
    [`liquid:${LIQUID_ADDRESS}`, LIQUID_ADDRESS],
    [`  ${BTC_ADDRESS}  `, BTC_ADDRESS],
  ])('strips the scheme and query from %s', (input, expected) => {
    expect(stripAddressUri(input)).toBe(expected);
  });
});

describe('parseInput', () => {
  interface ResolveCase {
    label: string;
    input: string;
    asset?: Asset;
    parsed: Partial<ParsedAddress>;
  }

  it.each<ResolveCase>([
    { label: 'a bare Bitcoin address', input: BTC_ADDRESS, parsed: { assetId: AssetId.BTC } },
    {
      label: 'a Bitcoin address on a BTC flow',
      input: `  ${BTC_ADDRESS}  `,
      asset: BTC,
      parsed: { address: BTC_ADDRESS, assetId: AssetId.BTC },
    },
    { label: 'a bare Liquid address', input: LIQUID_ADDRESS, parsed: { assetId: AssetId.LBTC } },
    {
      label: 'a Liquid address on a Lightning flow as L-BTC',
      input: LIQUID_ADDRESS,
      asset: LIGHTNING,
      parsed: { assetId: AssetId.LBTC },
    },
    {
      label: 'a Liquid address on a Tron USDt flow as L-USDt',
      input: LIQUID_ADDRESS,
      asset: USDT_TRX,
      parsed: { assetId: AssetId.USDT_LIQUID },
    },
    {
      label: 'a Liquid address on an L-USDt flow as L-USDt',
      input: LIQUID_ADDRESS,
      asset: LUSDT,
      parsed: { assetId: AssetId.USDT_LIQUID },
    },
    {
      label: 'a Tron address on an L-USDt flow as Tron USDt',
      input: TRON_ADDRESS,
      asset: LUSDT,
      parsed: { assetId: AssetId.USDT_TRX },
    },
    {
      label: 'a Liquid address on a DePix flow as DePix',
      input: LIQUID_ADDRESS,
      asset: DEPIX,
      parsed: { assetId: AssetId.DEPIX },
    },
    {
      label: 'a Solana address as Solana USDt',
      input: SOL_ADDRESS,
      parsed: { assetId: AssetId.USDT_SOL },
    },
    {
      label: 'a 0x address as Ethereum USDt, listing every 0x chain',
      input: ETH_ADDRESS,
      parsed: { assetId: AssetId.USDT_ETH, ambiguousAssetIds: ALL_0X_CHAINS },
    },
    {
      label: 'a 0x address on a BSC flow without flipping it to Ethereum',
      input: ETH_ADDRESS,
      asset: USDT_BEP,
      parsed: { assetId: AssetId.USDT_BEP, ambiguousAssetIds: ALL_0X_CHAINS },
    },
    {
      label: 'a bitcoin: URI with amount and label',
      input: `bitcoin:${BTC_ADDRESS}?amount=1.23&label=Example`,
      parsed: { address: BTC_ADDRESS, assetId: AssetId.BTC, amount: 123_000_000, label: 'Example' },
    },
    {
      label: 'a bitcoin: URI carrying a single satoshi',
      input: `bitcoin:${BTC_ADDRESS}?amount=0.00000001`,
      parsed: { address: BTC_ADDRESS, assetId: AssetId.BTC, amount: 1 },
    },
    {
      label: 'an upper-case BITCOIN: URI on a BTC flow',
      input: `BITCOIN:${BTC_ADDRESS}?amount=0.5`,
      asset: BTC,
      parsed: { address: BTC_ADDRESS, assetId: AssetId.BTC, amount: 50_000_000 },
    },
    {
      label: 'an upper-case LIQUIDNETWORK: URI on an L-BTC flow',
      input: `LIQUIDNETWORK:${LIQUID_ADDRESS}?amount=0.5`,
      asset: LBTC,
      parsed: { address: LIQUID_ADDRESS, assetId: AssetId.LBTC, amount: 50_000_000 },
    },
    {
      label: 'a liquidnetwork: URI declaring L-USDt on an L-USDt flow',
      input: `liquidnetwork:${LIQUID_ADDRESS}?amount=1.23&assetid=${L_USDT_HEX}&label=Example`,
      asset: LUSDT,
      parsed: {
        address: LIQUID_ADDRESS,
        assetId: AssetId.USDT_LIQUID,
        declaredAssetId: AssetId.USDT_LIQUID,
        amount: 123_000_000,
        label: 'Example',
      },
    },
    {
      label: 'a liquidnetwork: URI declaring L-USDt on a Tron USDt flow as L-USDt',
      input: `liquidnetwork:${LIQUID_ADDRESS}?assetid=${L_USDT_HEX}`,
      asset: USDT_TRX,
      parsed: { address: LIQUID_ADDRESS, assetId: AssetId.USDT_LIQUID },
    },
    {
      label: 'a liquidnetwork: URI with no assetid on an L-USDt flow as L-USDt',
      input: `liquidnetwork:${LIQUID_ADDRESS}?amount=1.23`,
      asset: LUSDT,
      parsed: { address: LIQUID_ADDRESS, assetId: AssetId.USDT_LIQUID },
    },
  ])('resolves $label', async ({ input, asset, parsed }) => {
    await expect(service.parseInput(input, asset)).resolves.toEqual({
      ok: true,
      parsed: expect.objectContaining({ address: input.trim(), ...parsed }),
    });
  });

  interface RejectCase {
    label: string;
    input: string;
    asset?: Asset;
    reason: AddressParseFailureReason;
  }

  it.each<RejectCase>([
    { label: 'blank input', input: '   ', asset: BTC, reason: AddressParseFailureReason.Empty },
    {
      label: 'unrecognised text',
      input: 'not-an-address',
      reason: AddressParseFailureReason.InvalidAddress,
    },
    {
      label: 'an unknown URI scheme',
      input: `invalid:${BTC_ADDRESS}`,
      asset: BTC,
      reason: AddressParseFailureReason.InvalidAddress,
    },
    {
      label: 'a Bitcoin address on an L-BTC flow',
      input: BTC_ADDRESS,
      asset: LBTC,
      reason: AddressParseFailureReason.NonMatchingAssetId,
    },
    {
      label: 'a Liquid address on a BTC flow',
      input: LIQUID_ADDRESS,
      asset: BTC,
      reason: AddressParseFailureReason.NonMatchingAssetId,
    },
    {
      label: 'a Bitcoin address on a Lightning flow',
      input: BTC_ADDRESS,
      asset: LIGHTNING,
      reason: AddressParseFailureReason.NonMatchingAssetId,
    },
    {
      label: 'a Lightning invoice on an L-USDt flow',
      input: COFFEE.value,
      asset: LUSDT,
      reason: AddressParseFailureReason.NonMatchingAssetId,
    },
    {
      label: 'a lightning address on an L-USDt flow',
      input: 'user@domain.com',
      asset: LUSDT,
      reason: AddressParseFailureReason.NonMatchingAssetId,
    },
    {
      label: 'a URI declaring L-USDt on an L-BTC flow',
      input: `liquidnetwork:${LIQUID_ADDRESS}?amount=1.23&assetid=${L_USDT_HEX}`,
      asset: LBTC,
      reason: AddressParseFailureReason.NonMatchingAssetId,
    },
    {
      label: 'a URI declaring an asset outside the managed list',
      input: `liquidnetwork:${LIQUID_ADDRESS}?assetid=${UNKNOWN_ASSET_HEX}`,
      reason: AddressParseFailureReason.AssetNotInManagedAssets,
    },
    {
      label: 'a bitcoin: URI carrying a Liquid address',
      input: `bitcoin:${LIQUID_ADDRESS}`,
      asset: BTC,
      reason: AddressParseFailureReason.NonMatchingAssetId,
    },
    {
      label: 'a liquidnetwork: URI carrying a Bitcoin address',
      input: `liquidnetwork:${BTC_ADDRESS}`,
      asset: LBTC,
      reason: AddressParseFailureReason.NonMatchingAssetId,
    },
    {
      label: 'a Bitcoin address on a DePix flow',
      input: BTC_ADDRESS,
      asset: DEPIX,
      reason: AddressParseFailureReason.NonMatchingAssetId,
    },
    {
      label: 'a TRON address with a broken checksum on a Tron USDt flow',
      input: brokenAltUsdtAddress('tron'),
      asset: USDT_TRX,
      reason: AddressParseFailureReason.InvalidAddress,
    },
    {
      label: 'a bitcoin: URI with no address',
      input: 'bitcoin:?amount=1',
      reason: AddressParseFailureReason.InvalidAddress,
    },
    {
      label: 'a liquidnetwork: URI with no address',
      input: 'liquidnetwork:',
      reason: AddressParseFailureReason.InvalidAddress,
    },
  ])('rejects $label', async ({ input, asset, reason }) => {
    await expect(service.parseInput(input, asset)).resolves.toEqual({ ok: false, reason });
  });

  it('rejects a SamRock setup link before any collaborator sees its one-time code', async () => {
    await expect(
      service.parseInput('https://btcpay.example.com/samrock/protocol?setup=btc&otp=123456', LBTC),
    ).resolves.toEqual({ ok: false, reason: AddressParseFailureReason.InvalidAddress });
    expect(fetchStub.calls).toEqual([]);
  });

  it.each([
    [
      'plain text',
      'abandon ability able about above absent absorb abstract absurd abuse access accident',
    ],
    [
      'a scheme-prefixed string',
      'bitcoin:abandon ability able about above absent absorb abstract absurd abuse access accident',
    ],
  ])('never logs the raw input for %s', async (_case, input) => {
    logger.clearHistory();
    await service.parseInput(input, BTC);
    expectNoSecretsLogged(['abandon ability able']);
  });

  describe('alt-USDt payment URIs', () => {
    const ETH_USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
    const BSC_USDT = '0x55d398326f99059ff775485246999027b3197955';
    const TRON_RECIPIENT = altUsdtPaymentUri('tron').address;
    const AMOUNT_38_78 = altUsdtPaymentUri('tron').amount;
    const ethTransfer = (query: string) =>
      `ethereum:${ETH_USDT}@1/transfer?address=${ETH_ADDRESS}&${query}`;

    it.each(ALT_USDT_PAYMENT_URIS)(
      'auto-detects the Bitrefill QR for $label',
      async ({ value, address, network, amount }) => {
        await expect(service.parseInput(value)).resolves.toStrictEqual({
          ok: true,
          parsed: { address, assetId: ALT_USDT_NETWORK_ASSET[network], amount },
        });
      },
    );

    it('defaults an EIP-681 URI without a chain id to Ethereum', async () => {
      const uri = `ethereum:${ETH_USDT}/transfer?address=${ETH_ADDRESS}&uint256=3.878e7`;
      await expect(service.parseInput(uri)).resolves.toStrictEqual({
        ok: true,
        parsed: { address: ETH_ADDRESS, assetId: AssetId.USDT_ETH, amount: AMOUNT_38_78 },
      });
    });

    it.each([
      ['no tron: amount', `tron:${TRON_RECIPIENT}`, TRON_RECIPIENT, AssetId.USDT_TRX],
      [
        'a zero tron: amount',
        `tron:${TRON_RECIPIENT}?amount=0.00`,
        TRON_RECIPIENT,
        AssetId.USDT_TRX,
      ],
      ['an empty tron: amount', `tron:${TRON_RECIPIENT}?amount=`, TRON_RECIPIENT, AssetId.USDT_TRX],
      [
        'no uint256',
        `ethereum:${ETH_USDT}@1/transfer?address=${ETH_ADDRESS}`,
        ETH_ADDRESS,
        AssetId.USDT_ETH,
      ],
      ['a zero uint256', ethTransfer('uint256=0'), ETH_ADDRESS, AssetId.USDT_ETH],
      ['an empty uint256', ethTransfer('uint256='), ETH_ADDRESS, AssetId.USDT_ETH],
    ])('keeps the address without an amount for %s', async (_label, uri, address, assetId) => {
      await expect(service.parseInput(uri)).resolves.toStrictEqual({
        ok: true,
        parsed: { address, assetId },
      });
    });

    it('switches a USDt-TRON flow to the chain the EIP-681 URI names', async () => {
      const uri = `ethereum:${BSC_USDT}@56/transfer?address=${ETH_ADDRESS}&uint256=3.878e19`;
      await expect(service.parseInput(uri, USDT_TRX)).resolves.toMatchObject({
        ok: true,
        parsed: { assetId: AssetId.USDT_BEP, amount: AMOUNT_38_78 },
      });
    });

    it.each([
      ['no selected asset', undefined],
      ['a USDt-TRON flow', USDT_TRX],
      ['a USDt-BSC flow', USDT_BEP],
    ])(
      'reads a chain-less recipient ethereum: URI listing every 0x chain on %s',
      async (_label, asset) => {
        await expect(
          service.parseInput(`ethereum:${ETH_ADDRESS}?amount=38.78`, asset),
        ).resolves.toStrictEqual({
          ok: true,
          parsed: {
            address: ETH_ADDRESS,
            assetId: AssetId.USDT_ETH,
            amount: AMOUNT_38_78,
            ambiguousAssetIds: ALL_0X_CHAINS,
          },
        });
      },
    );

    it('takes the chain a recipient ethereum: URI names over the selected asset', async () => {
      await expect(
        service.parseInput(`ethereum:${ETH_ADDRESS}@137?amount=38.78`, USDT_BEP),
      ).resolves.toStrictEqual({
        ok: true,
        parsed: { address: ETH_ADDRESS, assetId: AssetId.USDT_POL, amount: AMOUNT_38_78 },
      });
    });

    it('keeps the address of a recipient ethereum: URI without an amount', async () => {
      await expect(service.parseInput(`ethereum:${ETH_ADDRESS}`)).resolves.toStrictEqual({
        ok: true,
        parsed: {
          address: ETH_ADDRESS,
          assetId: AssetId.USDT_ETH,
          ambiguousAssetIds: ALL_0X_CHAINS,
        },
      });
    });

    it('returns nonMatchingAssetId for a tron: URI on a BTC flow', async () => {
      await expect(service.parseInput(`tron:${TRON_RECIPIENT}`, BTC)).resolves.toMatchObject({
        ok: false,
        reason: AddressParseFailureReason.NonMatchingAssetId,
      });
    });

    it.each([
      [
        'a contract that is not USDt on the named chain',
        `ethereum:${ETH_USDT}@56/transfer?address=${ETH_ADDRESS}`,
      ],
      ['an unsupported chain', `ethereum:${ETH_USDT}@10/transfer?address=${ETH_ADDRESS}`],
      ['a native-coin request to the contract', `ethereum:${ETH_USDT}@1?value=1e18`],
      [
        'an unsupported function',
        `ethereum:${ETH_USDT}@1/approve?address=${ETH_ADDRESS}&uint256=1`,
      ],
      ['a bad recipient', `ethereum:${ETH_USDT}@1/transfer?address=0x123&uint256=1`],
      ['a bad TRON address', 'tron:TPA9hWCpAjC2bN978L8KrBNBUuVAc1VbwY?amount=38.78'],
      ['a doubled chain id', `ethereum:${ETH_USDT}@1@56/transfer?address=${ETH_ADDRESS}`],
      ['an extra path segment', `ethereum:${ETH_USDT}@1/transfer/x?address=${ETH_ADDRESS}`],
      ['a comma-separated tron: amount', `tron:${TRON_RECIPIENT}?amount=38,78`],
      ['a fractional uint256', ethTransfer('uint256=3.8781e3')],
      [
        'a BSC amount below half a USDt unit',
        `ethereum:${BSC_USDT}@56/transfer?address=${ETH_ADDRESS}&uint256=1`,
      ],
      ['an amount too large to convert exactly', `tron:${TRON_RECIPIENT}?amount=22517999`],
      ['a native-coin request to a recipient', `ethereum:${ETH_ADDRESS}?value=1e18`],
      ['the USDt contract as the recipient', `ethereum:${ETH_USDT}?amount=1`],
      ['a recipient on an unsupported chain', `ethereum:${ETH_ADDRESS}@10?amount=1`],
      ['a recipient with a doubled chain id', `ethereum:${ETH_ADDRESS}@1@56?amount=1`],
      ['a bad ethereum: recipient', 'ethereum:0x123?amount=1'],
      [
        'a recipient amount finer than USDt precision',
        `ethereum:${ETH_ADDRESS}?amount=0.000000001`,
      ],
    ])('returns invalidAddress for %s', async (_label, uri) => {
      await expect(service.parseInput(uri)).resolves.toMatchObject({
        ok: false,
        reason: AddressParseFailureReason.InvalidAddress,
      });
      fetchStub.assertNeverCalled(MONEYBADGER_DECODE);
    });

    it.each([
      ['an exponent with a padded fraction', ethTransfer('uint256=3.87800000e7'), AMOUNT_38_78],
      ['a literal e+ exponent', ethTransfer('uint256=3.878e+7'), AMOUNT_38_78],
      ['a percent-encoded e+ exponent', ethTransfer('uint256=3.878e%2B7'), AMOUNT_38_78],
      ['the smallest 8-decimal tron: amount', `tron:${TRON_RECIPIENT}?amount=0.00000029`, 29],
      [
        'a full 8-decimal BSC amount',
        `ethereum:${BSC_USDT}@56/transfer?address=${ETH_ADDRESS}&uint256=38123456780000000000`,
        3_812_345_678,
      ],
      [
        'a BSC amount finer than USDt precision to the nearest unit',
        `ethereum:${BSC_USDT}@56/transfer?address=${ETH_ADDRESS}&uint256=38780000004000000000`,
        AMOUNT_38_78,
      ],
      [
        'the largest exactly convertible amount',
        `tron:${TRON_RECIPIENT}?amount=22517998.12345678`,
        2_251_799_812_345_678,
      ],
    ])('converts %s', async (_label, uri, amount) => {
      await expect(service.parseInput(uri)).resolves.toMatchObject({
        ok: true,
        parsed: { amount },
      });
    });
  });

  describe('Lightning inputs', () => {
    it('switches a BTC flow to Lightning for a bare invoice and reports its expiry', async () => {
      clockAtUnixSeconds(COFFEE_EXPIRES_AT);
      await expect(service.parseInput(COFFEE.value, BTC)).resolves.toEqual({
        ok: true,
        parsed: {
          address: COFFEE.value,
          assetId: AssetId.LIGHTNING,
          amount: COFFEE_AMOUNT,
          isExpired: false,
        },
      });
      jest.setSystemTime((COFFEE_EXPIRES_AT + 1) * 1000);
      await expect(service.parseInput(COFFEE.value, BTC)).resolves.toMatchObject({
        ok: true,
        parsed: { assetId: AssetId.LIGHTNING, isExpired: true },
      });
    });

    const LNURL_CASES: [string, string, string, Record<string, unknown>, Partial<ParsedAddress>][] =
      [
        [
          'a lightning address resolving to a pay request',
          VALID_LN_ADDRESS_1,
          WELLKNOWN_URL_1,
          createMockPayRequestJson(),
          {
            lnurlPayParams: expect.objectContaining({
              callback: 'https://service.com/callback',
              minSendableSats: 1,
              isFixedAmount: false,
            }),
            amount: undefined,
          },
        ],
        [
          'a fixed-amount pay request, taking its amount',
          VALID_LN_ADDRESS_1,
          WELLKNOWN_URL_1,
          createMockPayRequestJson({ minSendable: 21_000_000, maxSendable: 21_000_000 }),
          {
            lnurlPayParams: expect.objectContaining({
              isFixedAmount: true,
              maxSendableSats: 21_000,
            }),
            amount: 21_000,
          },
        ],
        [
          'an LNURL resolving to a withdraw voucher',
          VALID_LNURL_BECH32_1,
          VALID_LNURL_DECODED_URL_1,
          createMockWithdrawRequestJson(),
          {
            lnurlWithdrawParams: expect.objectContaining({
              k1: 'single-use-token',
              minWithdrawableSats: 1_000,
              maxWithdrawableSats: 10_000,
            }),
          },
        ],
        [
          'an LNURL whose service answers with an error, truncating the reason',
          VALID_LNURL_BECH32_1,
          VALID_LNURL_DECODED_URL_1,
          createMockErrorJson('x'.repeat(300)),
          {
            lnurlError: expect.objectContaining({
              failure: LnurlFailure.ServiceRejected,
              message: 'x'.repeat(200),
            }),
          },
        ],
      ];

    it.each(LNURL_CASES)(
      'switches a BTC flow to Lightning for %s',
      async (_case, input, url, reply, expected) => {
        fetchStub.on(url, { json: reply });
        await expect(service.parseInput(input, BTC)).resolves.toEqual({
          ok: true,
          parsed: { address: input, assetId: AssetId.LIGHTNING, ...expected },
        });
        expect(fetchStub.calls.map(call => call.url)).toEqual([url]);
      },
    );
  });

  describe('BIP21 with an embedded invoice', () => {
    const unified = `bitcoin:${BTC_ADDRESS}?lightning=${COFFEE.value}`;
    const asInvoice = {
      address: COFFEE.value,
      assetId: AssetId.LIGHTNING,
      amount: COFFEE_AMOUNT,
      lightningInvoice: COFFEE.value,
    };
    const asOnChain = { address: BTC_ADDRESS, assetId: AssetId.BTC };

    beforeEach(() => {
      clockAtUnixSeconds(BOLT11_SPEC_TIMESTAMP);
    });

    it.each([
      ['pays the invoice on a BTC flow while there is L-BTC to swap', BTC, 1_000, asInvoice],
      ['pays on-chain on a BTC flow with no spendable L-BTC', BTC, 0, asOnChain],
      ['pays the invoice when auto-detecting with spendable L-BTC', undefined, 1_000, asInvoice],
      ['pays on-chain when auto-detecting with no spendable L-BTC', undefined, 0, asOnChain],
      ['pays the invoice on an L-BTC flow even with no L-BTC', LBTC, 0, asInvoice],
    ])('%s', async (_case, asset, spendable, parsed) => {
      deps.getSpendableLbtc.mockReturnValue(spendable);
      await expect(service.parseInput(unified, asset)).resolves.toMatchObject({ ok: true, parsed });
    });

    it('falls back to the on-chain address on a BTC flow once the invoice has expired', async () => {
      jest.setSystemTime((COFFEE_EXPIRES_AT + 1) * 1000);
      await expect(service.parseInput(unified, BTC)).resolves.toMatchObject({
        ok: true,
        parsed: asOnChain,
      });
    });

    it('keeps an expired invoice on a Lightning flow so the user sees why it fails', async () => {
      jest.setSystemTime((COFFEE_EXPIRES_AT + 1) * 1000);
      await expect(service.parseInput(unified, LIGHTNING)).resolves.toMatchObject({
        ok: true,
        parsed: { ...asInvoice, isExpired: true },
      });
    });

    it('falls back to the on-chain address when the embedded invoice does not decode', async () => {
      await expect(
        service.parseInput(`bitcoin:${BTC_ADDRESS}?lightning=notaninvoice`, BTC),
      ).resolves.toMatchObject({ ok: true, parsed: asOnChain });
    });

    it('judges the spendable L-BTC, not the displayed balance, when built without deps', async () => {
      const getBalance = jest
        .spyOn(walletService, 'getBalance')
        .mockReturnValue({ displayBalance: 1_000, spendable: 0 });
      try {
        await expect(new AddressValidatorService().parseInput(unified, BTC)).resolves.toMatchObject(
          { ok: true, parsed: asOnChain },
        );
        expect(getBalance).toHaveBeenCalledWith(AssetId.LBTC);
      } finally {
        getBalance.mockRestore();
      }
    });

    it('never pays an embedded invoice from an L-USDt flow', async () => {
      const uri = `liquidnetwork:${LIQUID_ADDRESS}?lightning=${COFFEE.value}`;
      await expect(service.parseInput(uri, LUSDT)).resolves.toMatchObject({
        ok: true,
        parsed: { address: LIQUID_ADDRESS, assetId: AssetId.USDT_LIQUID },
      });
      expect(deps.getSpendableLbtc).not.toHaveBeenCalled();
    });

    it('keeps an upper-case unified QR invoice verbatim on a Lightning flow', async () => {
      const invoice = COFFEE.value.toUpperCase();
      const uri = `BITCOIN:${BTC_ADDRESS.toUpperCase()}?amount=0.0025&lightning=${invoice}`;
      await expect(service.parseInput(uri, LIGHTNING)).resolves.toMatchObject({
        ok: true,
        parsed: {
          address: COFFEE.value,
          assetId: AssetId.LIGHTNING,
          amount: COFFEE_AMOUNT,
          lightningInvoice: invoice,
        },
      });
    });
  });

  describe('Boltz routing hint', () => {
    const providerReply = (address: string, signedAddress = address) => ({
      bip21: `liquidnetwork:${address}?amount=0.0025`,
      signature: signAddress(signedAddress),
    });
    const directLiquidSend = {
      address: LIQUID_ADDRESS,
      assetId: AssetId.LBTC,
      isAquaToAquaSwap: true,
      amount: BOLTZ_HINT_AMOUNT,
    };
    const unblindedRedirect = providerReply(
      LIQUID_CONFIDENTIAL_P2WPKH.unconfidential,
      LIQUID_ADDRESS,
    );

    it.each([
      ['a bare invoice on a Lightning flow', BOLTZ_HINT_INVOICE, LIGHTNING],
      [
        'a BIP21 embedded invoice on a BTC flow',
        `bitcoin:${BTC_ADDRESS}?lightning=${BOLTZ_HINT_INVOICE}`,
        BTC,
      ],
    ])('turns %s into a direct Liquid send', async (_case, input, asset) => {
      deps.fetchReverseSwapBip21.mockResolvedValue(providerReply(LIQUID_ADDRESS));
      await expect(service.parseInput(input, asset)).resolves.toMatchObject({
        ok: true,
        parsed: directLiquidSend,
      });
      expect(deps.fetchReverseSwapBip21).toHaveBeenCalledWith(BOLTZ_HINT_INVOICE);
    });

    it('fails a bare invoice whose provider signature does not cover the address', async () => {
      deps.fetchReverseSwapBip21.mockResolvedValue(unblindedRedirect);
      await expect(service.parseInput(BOLTZ_HINT_INVOICE, LIGHTNING)).resolves.toEqual({
        ok: false,
        reason: AddressParseFailureReason.LnInvoiceError,
      });
    });

    it('falls back to on-chain for an embedded invoice whose signature does not verify', async () => {
      deps.fetchReverseSwapBip21.mockResolvedValue(unblindedRedirect);
      const uri = `bitcoin:${BTC_ADDRESS}?lightning=${BOLTZ_HINT_INVOICE}`;
      await expect(service.parseInput(uri, BTC)).resolves.toMatchObject({
        ok: true,
        parsed: { address: BTC_ADDRESS, assetId: AssetId.BTC },
      });
    });

    it.each([
      ['the provider is unreachable', () => Promise.reject(new Error('404'))],
      [
        'the provider URI has no amount',
        () =>
          Promise.resolve({
            bip21: `liquidnetwork:${LIQUID_ADDRESS}`,
            signature: signAddress(LIQUID_ADDRESS),
          }),
      ],
    ])('pays it as a plain Lightning invoice when %s', async (_case, reply) => {
      deps.fetchReverseSwapBip21.mockImplementation(reply);
      const result = await service.parseInput(BOLTZ_HINT_INVOICE, LIGHTNING);
      expect(result).toMatchObject({
        ok: true,
        parsed: { address: BOLTZ_HINT_INVOICE, assetId: AssetId.LIGHTNING },
      });
      expect(result.ok && result.parsed.isAquaToAquaSwap).toBeFalsy();
    });
  });

  describe('clipboard auto-paste (skipMoneybadger)', () => {
    const SEED_TEXT = Array(12).fill('abandon').join(' ');
    const SNAPSCAN_QR = 'https://pos-staging.snapscan.io/qr/N0utvgph';
    const AUTO_PASTE = { skipMoneybadger: true };

    it.each([
      ['L-BTC', LBTC],
      ['Lightning', LIGHTNING],
    ])('never sends seed-like text to MoneyBadger on %s', async (_label, asset) => {
      await expect(service.parseInput(SEED_TEXT, asset, AUTO_PASTE)).resolves.toMatchObject({
        ok: false,
      });
      fetchStub.assertNeverCalled(MONEYBADGER_DECODE);
    });

    it('accepts a Liquid address on L-BTC without calling MoneyBadger', async () => {
      await expect(service.parseInput(LIQUID_ADDRESS, LBTC, AUTO_PASTE)).resolves.toMatchObject({
        ok: true,
      });
      fetchStub.assertNeverCalled(MONEYBADGER_DECODE);
    });

    it('does not decode a retailer QR either', async () => {
      await service.parseInput(SNAPSCAN_QR, LIGHTNING, AUTO_PASTE);
      fetchStub.assertNeverCalled(MONEYBADGER_DECODE);
    });
  });

  describe('MoneyBadger fallback', () => {
    it.each([
      ['a bare Bitcoin address', BTC_ADDRESS, undefined],
      ['a Bitcoin address on a BTC flow', BTC_ADDRESS, BTC],
      ['a Tron address on an L-USDt flow', TRON_ADDRESS, LUSDT],
      ['a 0x address on a BSC flow', ETH_ADDRESS, USDT_BEP],
    ])('never sends %s to the decoder', async (_case, input, asset) => {
      await expect(service.parseInput(input, asset)).resolves.toMatchObject({ ok: true });
      fetchStub.assertNeverCalled(MONEYBADGER_DECODE);
    });

    describe('while layer-two flows still ask the decoder before the on-chain checks', () => {
      it.failing.each([
        ['a bare Liquid address', LIQUID_ADDRESS, undefined],
        ['a Liquid address on an L-BTC flow', LIQUID_ADDRESS, LBTC],
        ['a Bitcoin address on a Lightning flow', BTC_ADDRESS, LIGHTNING],
      ])('never sends %s to the decoder', async (_case, input, asset) => {
        await service.parseInput(input, asset);
        fetchStub.assertNeverCalled(MONEYBADGER_DECODE);
      });
    });

    it.each([
      ['when auto-detecting', undefined],
      ['on a Lightning flow', LIGHTNING],
    ])('resolves an unrecognised QR through the decoder %s', async (_case, asset) => {
      fetchStub
        .on(MONEYBADGER_DECODE, {
          json: { lightning_address: 'merchant@domain.com' },
          headers: { 'content-type': 'application/json' },
        })
        .on('https://domain.com/.well-known/lnurlp/merchant', { json: createMockPayRequestJson() });

      await expect(service.parseInput(ZAPPER_QR, asset)).resolves.toEqual({
        ok: true,
        parsed: {
          address: 'merchant@domain.com',
          assetId: AssetId.LIGHTNING,
          lnurlPayParams: expect.objectContaining({ callback: 'https://service.com/callback' }),
          amount: undefined,
        },
      });
      expect(fetchStub.calls.map(call => call.url)).toEqual([
        expect.stringMatching(MONEYBADGER_DECODE),
        'https://domain.com/.well-known/lnurlp/merchant',
      ]);
      expect(fetchStub.calls[0]).toMatchObject({ method: 'POST' });
      expect(JSON.parse(fetchStub.calls[0].body ?? '')).toEqual({
        qr_data: ZAPPER_QR,
        is_testnet: false,
      });
    });

    it('treats a decoder failure as an invalid address', async () => {
      fetchStub.on(MONEYBADGER_DECODE, { status: 400, json: { detail: 'Unrecognised QR' } });
      await expect(service.parseInput(ZAPPER_QR)).resolves.toEqual({
        ok: false,
        reason: AddressParseFailureReason.InvalidAddress,
      });
    });
  });
});

describe('resolveLightningSend', () => {
  const callbackUrl = `${PAY_PARAMS.callback}?amount=250000000`;

  beforeEach(() => {
    clockAtUnixSeconds(BOLT11_SPEC_TIMESTAMP);
  });

  it('resolves a Boltz reverse-swap invoice to a direct Liquid send', async () => {
    fetchStub.on(callbackUrl, { json: { pr: BOLTZ_HINT_INVOICE } });
    deps.fetchReverseSwapBip21.mockResolvedValue({
      bip21: `liquidnetwork:${LIQUID_ADDRESS}?amount=0.0025`,
      signature: signAddress(LIQUID_ADDRESS),
    });

    await expect(service.resolveLightningSend(PAY_PARAMS, BOLTZ_HINT_AMOUNT)).resolves.toEqual({
      isAquaToAquaSwap: true,
      address: LIQUID_ADDRESS,
      amount: BOLTZ_HINT_AMOUNT,
    });
  });

  it('leaves an ordinary invoice to the Lightning send path', async () => {
    fetchStub.on(callbackUrl, { json: { pr: COFFEE.value } });
    await expect(service.resolveLightningSend(PAY_PARAMS, COFFEE_AMOUNT)).resolves.toEqual({
      isAquaToAquaSwap: false,
    });
  });

  it('refuses an invoice whose amount differs from the one requested', async () => {
    fetchStub.on(`${PAY_PARAMS.callback}?amount=100000000`, {
      json: { pr: COFFEE.value },
    });
    await expect(service.resolveLightningSend(PAY_PARAMS, 100_000)).rejects.toMatchObject({
      failure: LnurlFailure.InvoiceMismatch,
    });
  });

  it('propagates the service reason when the LNURL callback refuses', async () => {
    const reason = 'Not enough inbound liquidity';
    fetchStub.on(callbackUrl, { json: { status: 'ERROR', reason } });
    await expect(service.resolveLightningSend(PAY_PARAMS, COFFEE_AMOUNT)).rejects.toMatchObject({
      failure: LnurlFailure.ServiceRejected,
      message: reason,
    });
  });
});
