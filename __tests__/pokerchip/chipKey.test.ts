import { base58check } from '@scure/base';
import * as bitcoin from 'bitcoinjs-lib';

import { initBitcoinEcc } from '../../src/services/address/initBitcoinEcc';
import { isSweepableChipAddress, parseChipKey } from '../../src/services/pokerchip/chipKey';
import {
  ChipEncryptedKeyError,
  ChipInvalidKeyError,
  ChipKeyAddressMismatchError,
  ChipUnsupportedAddressError,
  ChipUnsupportedScriptTypeError,
} from '../../src/services/pokerchip/chipErrors';
import {
  BITCOIN_P2PKH,
  BITCOIN_P2TR,
  BITCOIN_P2WPKH,
  LIQUID_CONFIDENTIAL_P2WPKH,
  VALID_BITCOIN_ADDRESSES,
  VALID_LIQUID_ADDRESSES,
  vectorByLabel,
} from '../kit/vectors/addresses';

// The canonical Casascius mini key from the format's own specification, and the three
// addresses it produces. Verified against bitcoinjs-lib in this repo.
const MINI_KEY = 'S6c56bnXQiBjk9mqSYE7ykVQ7NzrRy';
const COMPRESSED_P2WPKH = 'bc1q77xpty0n7d8arl3nnhphzp5m0dyjhumsv7usuc';
const COMPRESSED_P2PKH = '1PZuicD1ACRfBuKEgp2XaJhVvnwpeETDyn';
const UNCOMPRESSED_P2PKH = '1CciesT23BNionJeXrbxmjc7ywfiyM4oLW';

// MINI_KEY's compressed P2WPKH on Liquid: COMPRESSED_P2WPKH's witness program under the `ex` prefix.
const LIQUID_P2WPKH = 'ex1q77xpty0n7d8arl3nnhphzp5m0dyjhumsxhpg3c';

// LIQUID_P2WPKH with its last checksum character changed, so the address no longer decodes.
const LIQUID_BAD_CHECKSUM = `${LIQUID_P2WPKH.slice(0, -1)}d`;

// MINI_KEY's compressed key as the other Liquid address forms, derived with liquidjs-lib and each
// confirmed to decode with `liquid.address.toOutputScript`: legacy P2PKH, legacy P2SH and a
// confidential P2WPKH. Only the unconfidential `ex1...` form takes the Liquid sweep path.
const LIQUID_P2PKH = 'QKqHqoCRdUqbocGB5j1hDTDLoYdb9qT3tv';
const LIQUID_P2SH = 'Gvo9hbHoDQo8NeHMtVPCD1exitE38qDCPb';
const LIQUID_CONFIDENTIAL =
  'lq1qqv2hqlftferje93tcvedsarkv2ex4ah3yn9mc232ql83dj9cskwr9auvzkgl8u6068lr88wrwyrfk76f90ehquwwwh9lmmzgk';

// An unrelated key, used to prove a valid key is still refused for the wrong chip.
const OTHER_WIF = 'L1aW4aubDFB7yfras2S1mN3bqg9nwySY8nkoLmJebSLD5BWv3ENZ';

// A well-formed WIF carrying the secp256k1 group order n, which is one past the largest
// valid private key. Encoded from n with this repo's own base58check.
const OUT_OF_RANGE_WIF = 'L5oLkpV3aqBjhki6LmvChTCV6odsp4SXM6FfU2Gppt5kFqRzExJJ';

// Worked out independently of parseChipKey. A WIF payload is a version byte, the 32-byte
// scalar, then an optional compression flag; a mini key's scalar is the key's SHA-256.
const b58check = base58check((bytes: Uint8Array) => bitcoin.crypto.sha256(Buffer.from(bytes)));

function wifScalar(wif: string): Uint8Array {
  return b58check.decode(wif).slice(1, 33);
}

function miniKeyScalar(miniKey: string): Uint8Array {
  return bitcoin.crypto.sha256(Buffer.from(miniKey));
}

describe('parseChipKey', () => {
  it('accepts a mini key that controls the printed address', () => {
    const key = parseChipKey(MINI_KEY, COMPRESSED_P2WPKH);

    expect(key.scriptType).toBe('p2wpkh');
    expect(key.compressed).toBe(true);
    expect(key.scalar).toHaveLength(32);
    expect(key.publicKey).toHaveLength(33);
  });

  it('accepts the uppercase bech32 a QR actually carries', () => {
    // A chip's QR encodes bech32 uppercased; it decodes to the identical output script,
    // so a string comparison here would reject a perfectly good chip.
    expect(parseChipKey(MINI_KEY, COMPRESSED_P2WPKH.toUpperCase()).scriptType).toBe('p2wpkh');
  });

  it('reads a key written in groups as the key itself', () => {
    const expected = parseChipKey(MINI_KEY, COMPRESSED_P2WPKH).scalar;
    // The same key as a compressed WIF: the version byte, the scalar, the compression flag.
    const wif = b58check.encode(Uint8Array.from([0x80, ...miniKeyScalar(MINI_KEY), 0x01]));
    const wifInFours = (wif.match(/.{1,4}/g) ?? []).join(' ');

    expect(parseChipKey('S6c56 bnXQi Bjk9m\tqSYE7 ykVQ7  NzrRy', COMPRESSED_P2WPKH).scalar).toEqual(
      expected,
    );
    expect(parseChipKey(wifInFours, COMPRESSED_P2WPKH).scalar).toEqual(expected);
  });

  it('tries both compressions, since a mini key pins neither', () => {
    // The same key reaches an uncompressed legacy address; only the printed address says which.
    expect(() => parseChipKey(MINI_KEY, UNCOMPRESSED_P2PKH)).toThrow(
      ChipUnsupportedScriptTypeError,
    );
  });

  it('refuses a legacy chip rather than sweeping the wrong script type', () => {
    expect(() => parseChipKey(MINI_KEY, COMPRESSED_P2PKH)).toThrow(ChipUnsupportedScriptTypeError);
  });

  it('refuses a valid key that belongs to another chip', () => {
    expect(() => parseChipKey(OTHER_WIF, COMPRESSED_P2WPKH)).toThrow(ChipKeyAddressMismatchError);
  });

  it.each([LIQUID_P2WPKH, LIQUID_P2WPKH.toUpperCase()])(
    'binds a key to the Liquid chip address it controls (%s)',
    address => {
      const key = parseChipKey(MINI_KEY, address);
      expect(key.scriptType).toBe('p2wpkh');
      expect(key.compressed).toBe(true);
      expect(key.scalar).toEqual(parseChipKey(MINI_KEY, COMPRESSED_P2WPKH).scalar);
    },
  );

  it('refuses a key that does not control the Liquid chip', () => {
    expect(() => parseChipKey(OTHER_WIF, LIQUID_P2WPKH)).toThrow(ChipKeyAddressMismatchError);
  });

  it.each([
    ['a legacy Liquid P2PKH address', LIQUID_P2PKH],
    ['a legacy Liquid P2SH address', LIQUID_P2SH],
    ['a confidential Liquid address', LIQUID_CONFIDENTIAL],
    ['a Liquid address that does not decode', LIQUID_BAD_CHECKSUM],
  ])('names %s as an unsupported chip address, not the decoder error', (_label, address) => {
    expect(() => parseChipKey(MINI_KEY, address)).toThrow(ChipUnsupportedAddressError);
  });

  it('rejects a tampered mini key on its typo byte', () => {
    const tampered = `${MINI_KEY.slice(0, -1)}X`;
    expect(() => parseChipKey(tampered, COMPRESSED_P2WPKH)).toThrow(ChipInvalidKeyError);
  });

  it('rejects a WIF whose checksum does not hold', () => {
    const tampered = `${OTHER_WIF.slice(0, -1)}X`;
    expect(() => parseChipKey(tampered, COMPRESSED_P2WPKH)).toThrow(ChipInvalidKeyError);
  });

  it('names a passphrase-protected key instead of calling it invalid', () => {
    const bip38 = '6PRVWUbkzzsbcVac2qwfssoUJAN1Xhrg6bNk8J7Nzm5H7kxEbn2Nh2ZoGg';
    expect(() => parseChipKey(bip38, COMPRESSED_P2WPKH)).toThrow(ChipEncryptedKeyError);
  });

  it('rejects a code that is not a key at all', () => {
    expect(() => parseChipKey('not-a-key', COMPRESSED_P2WPKH)).toThrow(ChipInvalidKeyError);
  });

  it.each([
    ['a mismatched chip', OTHER_WIF, COMPRESSED_P2WPKH, wifScalar(OTHER_WIF)],
    ['an unsupported script type', MINI_KEY, COMPRESSED_P2PKH, miniKeyScalar(MINI_KEY)],
    ['an out-of-range scalar', OUT_OF_RANGE_WIF, COMPRESSED_P2WPKH, wifScalar(OUT_OF_RANGE_WIF)],
    ['an undecodable Liquid address', MINI_KEY, LIQUID_BAD_CHECKSUM, miniKeyScalar(MINI_KEY)],
    ['an unsupported Liquid address form', MINI_KEY, LIQUID_P2PKH, miniKeyScalar(MINI_KEY)],
  ])('zeroes the decoded scalar when it refuses %s', (_label, scanned, address, scalar) => {
    // A refusal returns nothing, so a scalar still alive here can never be zeroed by anyone.
    // It only exists inside parseChipKey, so it is recognised by its bytes as it is zeroed:
    // hashing and base58 decoding zero buffers of their own on every call.
    const originalFill = Uint8Array.prototype.fill;
    const zeroFills: { array: Uint8Array; before: Uint8Array }[] = [];
    const spy = jest
      .spyOn(Uint8Array.prototype, 'fill')
      .mockImplementation(function (this: Uint8Array, ...args: [number, number?, number?]) {
        if (args[0] === 0) zeroFills.push({ array: this, before: new Uint8Array(this) });
        return originalFill.apply(this, args);
      });

    try {
      expect(() => parseChipKey(scanned, address)).toThrow();
    } finally {
      spy.mockRestore();
    }

    const scalarFills = zeroFills.filter(({ before }) => Buffer.compare(before, scalar) === 0);
    expect(scalarFills).toHaveLength(1);
    expect(scalarFills[0].array.every(byte => byte === 0)).toBe(true);
  });

  it('refuses a scalar outside the curve order instead of calling it a mismatch', () => {
    // Without the isPrivate guard this reaches pointFromScalar, which returns null and
    // degrades into "wrong chip" rather than naming the real problem.
    expect(() => parseChipKey(OUT_OF_RANGE_WIF, COMPRESSED_P2WPKH)).toThrow(ChipInvalidKeyError);
  });

  it.each([
    ['a mismatched key', OTHER_WIF, COMPRESSED_P2WPKH],
    ['an unsupported script type', MINI_KEY, COMPRESSED_P2PKH],
    ['an out-of-range scalar', OUT_OF_RANGE_WIF, COMPRESSED_P2WPKH],
  ])('carries no key material in the error it throws for %s', (_label, scanned, address) => {
    // toLocalizedDetail renders into a copyable block, so the key must not reach any error.
    try {
      parseChipKey(scanned, address);
      throw new Error('expected a refusal');
    } catch (error) {
      const serialised = JSON.stringify(error, Object.getOwnPropertyNames(error));
      expect(serialised).not.toContain(scanned);
      expect(error).not.toHaveProperty('toLocalizedDetail');
    }
  });
});

describe('isSweepableChipAddress', () => {
  const bitcoinAddress = (label: string) => vectorByLabel(VALID_BITCOIN_ADDRESSES, label).value;
  const liquidAddress = (label: string) =>
    vectorByLabel(VALID_LIQUID_ADDRESSES, label).unconfidential;

  // A Taproot address only decodes once bitcoinjs-lib has its ECC library, which the app
  // registers at startup.
  beforeAll(() => initBitcoinEcc());

  it.each([
    ['a mainnet P2WPKH', BITCOIN_P2WPKH.value],
    ['a mainnet P2WPKH in uppercase', bitcoinAddress('mainnet P2WPKH in uppercase')],
    ['an unconfidential Liquid P2WPKH', LIQUID_CONFIDENTIAL_P2WPKH.unconfidential],
    [
      'an unconfidential Liquid P2WPKH in uppercase',
      LIQUID_CONFIDENTIAL_P2WPKH.unconfidential.toUpperCase(),
    ],
  ])('accepts %s', (_label, address) => {
    expect(isSweepableChipAddress(address)).toBe(true);
  });

  it.each([
    ['a mainnet P2PKH', BITCOIN_P2PKH.value],
    ['a mainnet P2SH', bitcoinAddress('mainnet P2SH')],
    ['a mainnet P2TR', BITCOIN_P2TR.value],
    ['a testnet P2WSH', bitcoinAddress('testnet P2WSH')],
    ['an unconfidential Liquid P2WSH', liquidAddress('mainnet confidential P2WSH')],
    ['a legacy Liquid P2PKH', liquidAddress('mainnet confidential P2PKH')],
    ['a legacy Liquid P2SH', liquidAddress('mainnet confidential P2SH-P2WPKH')],
    ['a confidential Liquid P2WPKH', LIQUID_CONFIDENTIAL_P2WPKH.value],
    ['text that is no address', 'not an address'],
  ])('refuses %s', (_label, address) => {
    expect(isSweepableChipAddress(address)).toBe(false);
  });
});
