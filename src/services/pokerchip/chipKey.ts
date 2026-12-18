import { base58check } from '@scure/base';
import * as bitcoin from 'bitcoinjs-lib';
import * as liquid from 'liquidjs-lib';
import * as ecc from '@bitcoinerlab/secp256k1';

import { bytesEqual } from '../address/base58AddressValidator';
import {
  ChipEncryptedKeyError,
  ChipInvalidKeyError,
  ChipKeyAddressMismatchError,
  ChipUnsupportedAddressError,
  ChipUnsupportedScriptTypeError,
} from './chipErrors';

/** Script types a chip's address can take. Only p2wpkh can be swept today. */
export type ChipScriptType = 'p2wpkh' | 'p2pkh' | 'p2sh-p2wpkh';

export interface ChipKey {
  /** The 32-byte secp256k1 scalar; its holder zeroes it with `zeroChipKey` on every exit. */
  scalar: Uint8Array;
  publicKey: Uint8Array;
  compressed: boolean;
  /** Proven to produce the chip's printed address. */
  scriptType: ChipScriptType;
}

export function zeroChipKey(key: ChipKey | undefined): void {
  key?.scalar.fill(0);
}

const WIF_VERSION = 0x80;
const COMPRESSION_FLAG = 0x01;
const MINI_KEY_LENGTH = 30;
const BIP38_PREFIX = '6P';
const P2WPKH_SCRIPT_LENGTH = 22;
const OP_0 = 0x00;
const PUSH_20_BYTES = 0x14;
// Matched by prefix rather than chipAddress's chain detection, whose address validator imports the
// GDK-backed services this parser should not load.
const LIQUID_ADDRESS_PREFIX = /^ex1/i;

const b58check = base58check((bytes: Uint8Array) => bitcoin.crypto.sha256(Buffer.from(bytes)));

/**
 * A mini key is well-formed when appending '?' and hashing yields a leading zero byte.
 * That is the format's only built-in typo check.
 */
function isMiniKey(input: string): boolean {
  if (input.length !== MINI_KEY_LENGTH || !input.startsWith('S')) return false;
  return bitcoin.crypto.sha256(Buffer.from(`${input}?`))[0] === 0;
}

/** The scalar, plus whether the encoding pinned a compression choice. */
function decodeScalar(input: string): { scalar: Uint8Array; compressed?: boolean } {
  if (isMiniKey(input)) {
    // The mini-key format carries no compression flag; the printed address decides.
    return { scalar: bitcoin.crypto.sha256(Buffer.from(input)) };
  }

  let payload: Uint8Array;
  try {
    payload = b58check.decode(input);
  } catch {
    throw new ChipInvalidKeyError();
  }

  const hasFlag = payload.length === 34 && payload[33] === COMPRESSION_FLAG;
  if (payload[0] !== WIF_VERSION || (payload.length !== 33 && !hasFlag)) {
    payload.fill(0);
    throw new ChipInvalidKeyError();
  }

  // `slice` copies, so the decoded buffer is a second live copy of the key.
  const scalar = payload.slice(1, 33);
  payload.fill(0);
  return { scalar, compressed: hasFlag };
}

function addressScript(address: string): Uint8Array {
  try {
    if (LIQUID_ADDRESS_PREFIX.test(address)) {
      return liquid.address.toOutputScript(address, liquid.networks.liquid);
    }
    return bitcoin.address.toOutputScript(address, bitcoin.networks.bitcoin);
  } catch {
    // The decoders' own text names the address and means nothing to the user.
    throw new ChipUnsupportedAddressError();
  }
}

export function isSweepableChipAddress(address: string): boolean {
  try {
    const script = addressScript(address);
    return (
      script.length === P2WPKH_SCRIPT_LENGTH && script[0] === OP_0 && script[1] === PUSH_20_BYTES
    );
  } catch {
    return false;
  }
}

function candidateScript(pubkey: Uint8Array, type: ChipScriptType): Uint8Array | undefined {
  const options = { pubkey: Buffer.from(pubkey), network: bitcoin.networks.bitcoin };
  try {
    if (type === 'p2wpkh') return bitcoin.payments.p2wpkh(options).output;
    if (type === 'p2pkh') return bitcoin.payments.p2pkh(options).output;
    return bitcoin.payments.p2sh({ redeem: bitcoin.payments.p2wpkh(options) }).output;
  } catch {
    // p2wpkh and p2sh-p2wpkh reject a 65-byte uncompressed key by design.
    return undefined;
  }
}

/**
 * Never accepts a key on its own: an unproven key would sweep whatever balance it happens to
 * control, which is not necessarily the chip the user is holding.
 */
export function parseChipKey(scanned: string, printedAddress: string): ChipKey {
  // Neither key format contains whitespace, so a key typed or printed in groups is read whole.
  const input = scanned.replace(/\s/g, '');

  if (input.startsWith(BIP38_PREFIX)) {
    throw new ChipEncryptedKeyError();
  }

  const { scalar, compressed } = decodeScalar(input);

  // A key we are about to refuse must not outlive the refusal: on every exit below except
  // the successful one the caller is left with no reference through which to zero it.
  try {
    if (!ecc.isPrivate(scalar)) {
      throw new ChipInvalidKeyError();
    }

    // Compare output scripts, not address strings: a QR carries bech32 uppercased, which
    // is valid per BIP173 and decodes to the identical script.
    const target = addressScript(printedAddress);
    const compressions = compressed === undefined ? [true, false] : [compressed];
    const types: ChipScriptType[] = ['p2wpkh', 'p2pkh', 'p2sh-p2wpkh'];

    for (const isCompressed of compressions) {
      const publicKey = ecc.pointFromScalar(scalar, isCompressed);
      if (!publicKey) continue;

      for (const scriptType of types) {
        const script = candidateScript(publicKey, scriptType);
        if (script && bytesEqual(script, target)) {
          if (scriptType !== 'p2wpkh') {
            throw new ChipUnsupportedScriptTypeError(scriptType);
          }
          return { scalar, publicKey, compressed: isCompressed, scriptType };
        }
      }
    }

    throw new ChipKeyAddressMismatchError();
  } catch (error) {
    scalar.fill(0);
    throw error;
  }
}
