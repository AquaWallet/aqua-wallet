import { decodeCompactSeedQr, encodeCompactSeedQr } from '../../src/services/mnemonic/seedQr';
import { SEEDQR_VECTORS } from '../kit/vectors/mnemonics';

const words = (phrase: string): string[] => phrase.split(' ');
const withWordCount = (count: number) =>
  SEEDQR_VECTORS.filter(vector => words(vector.value).length === count);
const ELEVEN_ABANDON = new Array<string>(11).fill('abandon');

describe('encodeCompactSeedQr', () => {
  it.each(SEEDQR_VECTORS)('encodes $label as its SeedQR digit stream', ({ value, digits }) => {
    expect(encodeCompactSeedQr(words(value))).toBe(digits);
  });

  it.each<[string, string[]]>([
    ['an empty word list', []],
    ['a word outside the wordlist', [...ELEVEN_ABANDON, 'bitcoin']],
    ['a word that is not lower case', ['Abandon', ...ELEVEN_ABANDON]],
  ])('returns null for %s', (_label, input) => {
    expect(encodeCompactSeedQr(input)).toBeNull();
  });
});

describe('decodeCompactSeedQr', () => {
  it.each(withWordCount(12))('decodes the digit stream of $label', ({ value, digits }) => {
    expect(decodeCompactSeedQr(digits)).toEqual(words(value));
  });

  it('decodes the first and last wordlist indices inside surrounding whitespace', () => {
    expect(decodeCompactSeedQr(`\t0000${'2047'.repeat(11)}\r\n`)).toEqual([
      'abandon',
      ...new Array<string>(11).fill('zoo'),
    ]);
  });

  it.each(withWordCount(24))(
    'returns null for the 96-digit stream of $label, since restore takes 12 words',
    ({ digits }) => {
      expect(decodeCompactSeedQr(digits)).toBeNull();
    },
  );

  it.each([
    ['an empty string', ''],
    ['whitespace only', '   '],
    ['a letter among the digits', `000a${'0000'.repeat(11)}`],
    ['47 digits', '0'.repeat(47)],
    ['49 digits', '0'.repeat(49)],
    ['index 2048', `2048${'0000'.repeat(11)}`],
    ['a space inside the digits', `0000 ${'0000'.repeat(10)}000`],
  ])('returns null for %s', (_label, raw) => {
    expect(decodeCompactSeedQr(raw)).toBeNull();
  });
});
