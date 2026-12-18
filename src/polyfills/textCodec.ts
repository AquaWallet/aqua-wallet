import { Buffer } from 'buffer';

/**
 * UTF-8 `TextEncoder` / `TextDecoder` over `Buffer`, installed only for whichever global the engine
 * is missing. Hermes ships `TextEncoder` but no `TextDecoder`, and libraries reached at startup
 * (`uint8array-tools`, via `bitcoinjs-lib`) construct both at module scope, so the missing half has
 * to exist before any other module body runs.
 *
 * Only the `utf-8` encoding is supported; legacy encodings and streaming decode are not.
 */

const REPLACEMENT_CHARACTER = String.fromCharCode(0xfffd);
const BOM_CODE = 0xfeff;

const UTF8_LABELS = new Set([
  'unicode-1-1-utf-8',
  'unicode11utf8',
  'unicode20utf8',
  'utf-8',
  'utf8',
  'x-unicode20utf8',
]);

export interface TextEncoderEncodeIntoResult {
  read: number;
  written: number;
}

export interface TextDecoderConstructorOptions {
  fatal?: boolean;
  ignoreBOM?: boolean;
}

export interface TextDecodeOptions {
  stream?: boolean;
}

/**
 * `Buffer` collapses a run of consecutive unpaired surrogates into a single U+FFFD, while the
 * WHATWG encoder emits one per surrogate. Normalising first is what makes the two agree.
 */
function toWellFormed(input: string): string {
  let result = '';
  let copiedUpTo = 0;

  for (let index = 0; index < input.length; index++) {
    const code = input.charCodeAt(index);
    if (code < 0xd800 || code > 0xdfff) {
      continue;
    }

    if (code <= 0xdbff) {
      const trail = input.charCodeAt(index + 1);
      if (trail >= 0xdc00 && trail <= 0xdfff) {
        index++;
        continue;
      }
    }

    result += input.slice(copiedUpTo, index) + REPLACEMENT_CHARACTER;
    copiedUpTo = index + 1;
  }

  return copiedUpTo === 0 ? input : result + input.slice(copiedUpTo);
}

function toBytes(input?: ArrayBuffer | ArrayBufferView): Uint8Array {
  if (input === undefined) {
    return new Uint8Array(0);
  }
  if (input instanceof Uint8Array) {
    return input;
  }
  if (ArrayBuffer.isView(input)) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  return new Uint8Array(input);
}

/**
 * `Buffer` replaces malformed sequences silently, so `fatal` mode detects them by re-encoding:
 * a round-trip only differs when the input was not valid UTF-8. Runs before BOM stripping, since
 * a stripped BOM would not survive the round-trip either.
 */
function isValidUtf8(bytes: Uint8Array, decoded: string): boolean {
  const reEncoded = Buffer.from(decoded, 'utf8');
  if (reEncoded.length !== bytes.length) {
    return false;
  }
  for (let index = 0; index < bytes.length; index++) {
    if (reEncoded[index] !== bytes[index]) {
      return false;
    }
  }
  return true;
}

export class TextEncoderPolyfill {
  readonly encoding = 'utf-8';

  encode(input = ''): Uint8Array {
    return new Uint8Array(Buffer.from(toWellFormed(input), 'utf8'));
  }

  encodeInto(source: string, destination: Uint8Array): TextEncoderEncodeIntoResult {
    let read = 0;
    let written = 0;

    // Per code point, so a multi-byte character is never split across the end of `destination`.
    for (const character of toWellFormed(source)) {
      const bytes = Buffer.from(character, 'utf8');
      if (written + bytes.length > destination.length) {
        break;
      }
      destination.set(bytes, written);
      written += bytes.length;
      read += character.length;
    }

    return { read, written };
  }
}

export class TextDecoderPolyfill {
  readonly encoding = 'utf-8';
  readonly fatal: boolean;
  readonly ignoreBOM: boolean;

  constructor(label = 'utf-8', options: TextDecoderConstructorOptions = {}) {
    if (!UTF8_LABELS.has(label.trim().toLowerCase())) {
      throw new RangeError(`TextDecoder: unsupported encoding "${label}", only utf-8 is available`);
    }
    this.fatal = options.fatal === true;
    this.ignoreBOM = options.ignoreBOM === true;
  }

  decode(input?: ArrayBuffer | ArrayBufferView, options: TextDecodeOptions = {}): string {
    if (options.stream === true) {
      throw new Error('TextDecoder: streaming decode is not supported');
    }

    const bytes = toBytes(input);
    const decoded = Buffer.from(bytes).toString('utf8');

    if (this.fatal && !isValidUtf8(bytes, decoded)) {
      throw new TypeError('TextDecoder: the encoded data was not valid utf-8');
    }

    return !this.ignoreBOM && decoded.charCodeAt(0) === BOM_CODE ? decoded.slice(1) : decoded;
  }
}

// The ambient declarations for these globals describe a full WHATWG implementation, which this
// utf-8-only shim deliberately is not, so installation goes through a narrow view of the global.
const globalScope = globalThis as unknown as {
  TextEncoder?: unknown;
  TextDecoder?: unknown;
};

// Each global is filled independently: the engine may provide one and not the other.
if (typeof globalScope.TextEncoder !== 'function') {
  globalScope.TextEncoder = TextEncoderPolyfill;
}

if (typeof globalScope.TextDecoder !== 'function') {
  globalScope.TextDecoder = TextDecoderPolyfill;
}
