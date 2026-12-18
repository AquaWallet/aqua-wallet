import { TextDecoderPolyfill, TextEncoderPolyfill } from '../../src/polyfills/textCodec';

// Node provides the real WHATWG codecs, so every case is checked against them rather than
// against hand-written expectations. Non-ASCII inputs are built from code points so the file
// itself stays ASCII and no case depends on how an editor saved it.
const nativeEncoder = new global.TextEncoder();
const nativeDecoder = new global.TextDecoder('utf-8');

const encoder = new TextEncoderPolyfill();
const bytes = (...values: number[]) => Uint8Array.from(values);
const chars = (...codeUnits: number[]) => String.fromCharCode(...codeUnits);

const REPLACEMENT = chars(0xfffd);
const BOM = chars(0xfeff);
const E_ACUTE = chars(0xe9);
const HIGH_SURROGATE = chars(0xd800);
const LOW_SURROGATE = chars(0xdc00);
const EMOJI = String.fromCodePoint(0x1f600);

describe('textCodec polyfill', () => {
  describe('encode', () => {
    it.each([
      ['empty', ''],
      ['ascii', 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh'],
      ['nul', chars(0)],
      ['accented', 'h' + E_ACUTE + 'llo'],
      ['cjk', chars(0x4e2d, 0x6587)],
      ['combining mark', 'e' + chars(0x301)],
      ['astral', EMOJI],
      ['lone high surrogate', HIGH_SURROGATE],
      ['lone low surrogate', LOW_SURROGATE],
      ['surrogate between ascii', 'a' + HIGH_SURROGATE + 'b'],
      ['two consecutive lone surrogates', HIGH_SURROGATE + HIGH_SURROGATE],
      ['three consecutive lone surrogates', chars(0xd800, 0xdbff, 0xd800)],
      ['lone surrogate after BMP boundary', chars(0xd7ff, 0xd800, 0xd800)],
      ['valid pair then lone surrogate', EMOJI + HIGH_SURROGATE],
    ])('matches the native encoder for %s', (_label, input) => {
      expect(Array.from(encoder.encode(input))).toEqual(Array.from(nativeEncoder.encode(input)));
    });

    it('defaults to an empty string', () => {
      expect(encoder.encode()).toHaveLength(0);
    });

    it('encodeInto stops before splitting a multi-byte character', () => {
      const destination = new Uint8Array(5);
      // The emoji needs 4 bytes and each letter 1, so only the emoji plus one letter fit.
      expect(encoder.encodeInto(EMOJI + 'ab', destination)).toEqual({ read: 3, written: 5 });
      expect(Array.from(destination)).toEqual(Array.from(nativeEncoder.encode(EMOJI + 'a')));

      const tooSmall = new Uint8Array(3);
      expect(encoder.encodeInto(EMOJI, tooSmall)).toEqual({ read: 0, written: 0 });
    });
  });

  describe('decode', () => {
    it.each([
      ['ascii', bytes(0x61, 0x62)],
      ['two-byte', bytes(0xc3, 0xa9)],
      ['three-byte', bytes(0xe4, 0xb8, 0xad)],
      ['four-byte', bytes(0xf0, 0x9f, 0x98, 0x80)],
      ['empty', bytes()],
    ])('matches the native decoder for %s', (_label, input) => {
      expect(new TextDecoderPolyfill().decode(input)).toBe(nativeDecoder.decode(input));
    });

    it('strips a leading BOM by default and keeps it with ignoreBOM', () => {
      const withBom = bytes(0xef, 0xbb, 0xbf, 0x41);

      expect(new TextDecoderPolyfill().decode(withBom)).toBe(nativeDecoder.decode(withBom));
      expect(new TextDecoderPolyfill().decode(withBom)).toBe('A');
      expect(new TextDecoderPolyfill('utf-8', { ignoreBOM: true }).decode(withBom)).toBe(BOM + 'A');
    });

    it('replaces malformed sequences when not fatal', () => {
      expect(new TextDecoderPolyfill().decode(bytes(0xff))).toContain(REPLACEMENT);
    });

    it('throws on malformed input when fatal', () => {
      const fatal = new TextDecoderPolyfill('utf-8', { fatal: true });

      expect(() => fatal.decode(bytes(0xff))).toThrow(TypeError);
      expect(() => fatal.decode(bytes(0xc3))).toThrow(TypeError);
      expect(fatal.decode(bytes(0xc3, 0xa9))).toBe(E_ACUTE);
      // A genuine U+FFFD must survive fatal mode instead of being taken for a replacement.
      expect(fatal.decode(bytes(0xef, 0xbf, 0xbd))).toBe(REPLACEMENT);
    });

    it('accepts every ArrayBufferView shape, an ArrayBuffer, and no argument', () => {
      const decoder = new TextDecoderPolyfill();
      const source = bytes(0x41, 0x42, 0x43, 0x44);

      expect(decoder.decode(source.buffer)).toBe('ABCD');
      expect(decoder.decode(new DataView(source.buffer, 1, 2))).toBe('BC');
      expect(decoder.decode(source.subarray(2))).toBe('CD');
      expect(decoder.decode()).toBe('');
    });

    it('rejects encodings other than utf-8', () => {
      expect(() => new TextDecoderPolyfill('utf-16le')).toThrow(RangeError);
      expect(() => new TextDecoderPolyfill('windows-1252')).toThrow(RangeError);
      expect(new TextDecoderPolyfill('UTF8').encoding).toBe('utf-8');
    });

    it('rejects streaming decode', () => {
      expect(() => new TextDecoderPolyfill().decode(bytes(0x41), { stream: true })).toThrow();
    });
  });

  it('leaves an engine-provided global in place', () => {
    // Node supplies both codecs, so importing the module must not have replaced them.
    expect(global.TextEncoder).toBe(nativeEncoder.constructor);
    expect(global.TextDecoder).toBe(nativeDecoder.constructor);
  });
});
