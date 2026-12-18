import { mnemonicToEntropy, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { bech32 } from 'bech32';
import * as bitcoin from 'bitcoinjs-lib';
import { decode } from 'light-bolt11-decoder';
import * as liquid from 'liquidjs-lib';
import { initBitcoinEcc } from '../../src/services/address/initBitcoinEcc';
import { isEthAddress, isSolAddress, isTronAddress } from '../../src/services/address/patterns';
import {
  ALT_USDT_PAYMENT_URIS,
  INVALID_ALT_USDT_ADDRESSES,
  INVALID_BIP21_URIS,
  INVALID_BITCOIN_ADDRESSES,
  INVALID_LIQUID_ADDRESSES,
  VALID_ALT_USDT_ADDRESSES,
  VALID_BIP21_URIS,
  VALID_BITCOIN_ADDRESSES,
  VALID_LIQUID_ADDRESSES,
  type AltUsdtChain,
} from '../kit/vectors/addresses';
import {
  BOLT11_SPEC_PAYMENT_HASH,
  BOLT11_SPEC_TIMESTAMP,
  INVALID_BOLT11_INVOICES,
  INVALID_LNURLS,
  VALID_BOLT11_INVOICES,
  VALID_LNURLS,
} from '../kit/vectors/invoices';
import {
  INVALID_BIP39_MNEMONICS,
  SEEDQR_VECTORS,
  VALID_BIP39_MNEMONICS,
} from '../kit/vectors/mnemonics';

const toHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

const ALT_USDT_CHECKS: Record<AltUsdtChain, (address: string) => boolean> = {
  tron: isTronAddress,
  solana: isSolAddress,
  ethereum: isEthAddress,
};

function decodeInvoiceFields(invoice: string) {
  const decoded = decode(invoice);
  const valueOf = (name: string): unknown => {
    const section = decoded.sections.find(s => s.name === name);
    return section && 'value' in section ? section.value : null;
  };
  return {
    amountMsat: valueOf('amount'),
    timestamp: valueOf('timestamp'),
    paymentHash: valueOf('payment_hash'),
    description: valueOf('description'),
    expirySeconds: valueOf('expiry'),
    routeHintChannelIds: decoded.route_hints.map(hint => hint.map(hop => hop.short_channel_id)),
  };
}

beforeAll(() => initBitcoinEcc());

describe('Bitcoin address vectors', () => {
  it.each(VALID_BITCOIN_ADDRESSES)('$label maps to its output script', vector => {
    const script = bitcoin.address.toOutputScript(vector.value, bitcoin.networks[vector.network]);
    expect(toHex(script)).toBe(vector.scriptHex);
  });

  it.each(INVALID_BITCOIN_ADDRESSES)('$label is rejected on mainnet and testnet', ({ value }) => {
    expect(() => bitcoin.address.toOutputScript(value, bitcoin.networks.bitcoin)).toThrow();
    expect(() => bitcoin.address.toOutputScript(value, bitcoin.networks.testnet)).toThrow();
  });
});

describe('Liquid address vectors', () => {
  it.each(VALID_LIQUID_ADDRESSES)('$label unblinds to its pair and script', vector => {
    const network = liquid.networks[vector.network];
    const unblinded = liquid.address.fromConfidential(vector.value);
    expect(unblinded.unconfidentialAddress).toBe(vector.unconfidential);
    expect(toHex(unblinded.blindingKey)).toBe(vector.blindingPubkeyHex);
    expect(toHex(liquid.address.toOutputScript(vector.value, network))).toBe(vector.scriptHex);
    expect(toHex(liquid.address.toOutputScript(vector.unconfidential, network))).toBe(
      vector.scriptHex,
    );
  });

  it.each(INVALID_LIQUID_ADDRESSES)('$label is rejected on mainnet', ({ value }) => {
    expect(() => liquid.address.toOutputScript(value, liquid.networks.liquid)).toThrow();
  });
});

describe('alt-USDt address vectors', () => {
  it.each(VALID_ALT_USDT_ADDRESSES)('$label passes its chain check', ({ value, chain }) => {
    expect(ALT_USDT_CHECKS[chain](value)).toBe(true);
  });

  it.each(INVALID_ALT_USDT_ADDRESSES)('$label fails its chain check', ({ value, chain }) => {
    expect(ALT_USDT_CHECKS[chain](value)).toBe(false);
  });

  it.each(ALT_USDT_PAYMENT_URIS)(
    'the $label payment URI carries a recipient that passes its chain check',
    ({ value, address, chain }) => {
      expect(value).toContain(address);
      expect(ALT_USDT_CHECKS[chain](address)).toBe(true);
    },
  );
});

describe('BIP-21 URI vectors', () => {
  it('every URI is built on its checksum-valid Bitcoin address', () => {
    for (const { value, address } of [...VALID_BIP21_URIS, ...INVALID_BIP21_URIS]) {
      expect(value.split('?')[0]).toBe(`bitcoin:${address}`);
      expect(() => bitcoin.address.toOutputScript(address, bitcoin.networks.bitcoin)).not.toThrow();
    }
  });
});

describe('BOLT-11 invoice vectors', () => {
  it.each(VALID_BOLT11_INVOICES)('$label decodes to its fields', vector => {
    expect(decodeInvoiceFields(vector.value)).toEqual({
      amountMsat: vector.amountMsat,
      timestamp: BOLT11_SPEC_TIMESTAMP,
      paymentHash: BOLT11_SPEC_PAYMENT_HASH,
      description: vector.description,
      expirySeconds: vector.expirySeconds,
      routeHintChannelIds: vector.routeHintChannelIds,
    });
  });

  it.each(INVALID_BOLT11_INVOICES)('$label is rejected', ({ value }) => {
    expect(() => decode(value)).toThrow();
  });
});

describe('LNURL vectors', () => {
  it.each(VALID_LNURLS)('$label decodes to its URL', ({ value, url }) => {
    const { words } = bech32.decode(value, value.length);
    expect(Buffer.from(bech32.fromWords(words)).toString('utf8')).toBe(url);
  });

  it.each(INVALID_LNURLS)('$label is rejected', ({ value }) => {
    expect(() => bech32.decode(value, value.length)).toThrow();
  });
});

describe('BIP-39 mnemonic vectors', () => {
  it.each(VALID_BIP39_MNEMONICS)('$label encodes its entropy', ({ value, entropyHex }) => {
    expect(validateMnemonic(value, wordlist)).toBe(true);
    expect(toHex(mnemonicToEntropy(value, wordlist))).toBe(entropyHex);
  });

  it.each(INVALID_BIP39_MNEMONICS)('$label is rejected', ({ value }) => {
    expect(validateMnemonic(value, wordlist)).toBe(false);
  });
});

describe('SeedQR vectors', () => {
  it.each(SEEDQR_VECTORS)('$label is a valid mnemonic whose digits index its words', vector => {
    const words = vector.value.split(' ');
    expect(validateMnemonic(vector.value, wordlist)).toBe(true);
    expect(vector.digits).toHaveLength(words.length * 4);
    const indexed = words.map((_, i) => wordlist[Number(vector.digits.slice(i * 4, i * 4 + 4))]);
    expect(indexed).toEqual(words);
  });
});
