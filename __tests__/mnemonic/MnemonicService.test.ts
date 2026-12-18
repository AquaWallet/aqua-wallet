import { mnemonicService } from '../../src/services/mnemonic/MnemonicService';
import { SEEDQR_VECTORS, VALID_BIP39_MNEMONICS } from '../kit/vectors/mnemonics';

const ABANDON_ABOUT =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

const seedQrMnemonic = (label: string): string => {
  const vector = SEEDQR_VECTORS.find(v => v.label.startsWith(label));
  if (!vector) {
    throw new Error(`No SeedQR vector labelled ${label}`);
  }
  return vector.value;
};

// Wallet ids are the keychain keys every seed is stored under: a locked id must never change.
const LOCKED_WALLET_IDS: { mnemonic: string; walletId: string }[] = [
  ...VALID_BIP39_MNEMONICS.flatMap(v =>
    v.walletId === null ? [] : [{ mnemonic: v.value, walletId: v.walletId }],
  ),
  { mnemonic: seedQrMnemonic('SeedSigner vector 4'), walletId: '0948d268' },
];

describe('generateWalletId', () => {
  it.each(LOCKED_WALLET_IDS)(
    'derives the locked storage-key id $walletId',
    async ({ mnemonic, walletId }) => {
      const id = await mnemonicService.generateWalletId(mnemonic);

      expect(id).toBe(walletId);
      expect(mnemonicService.isValidWalletId(id)).toBe(true);
    },
  );

  it('rejects a phrase whose word count BIP-39 does not allow', async () => {
    await expect(mnemonicService.generateWalletId(`${ABANDON_ABOUT} abandon`)).rejects.toThrow(
      'Invalid mnemonic',
    );
  });
});

describe('isValidWalletId', () => {
  it.each<[string, boolean]>([
    ['73C5DA0A', true],
    ['', false],
    ['73c5da0', false],
    ['73c5da0a0', false],
    ['73c5da0g', false],
    [' 73c5da0a', false],
    ['73c5da0a\n', false],
  ])('treats %j as a wallet id: %s', (id, valid) => {
    expect(mnemonicService.isValidWalletId(id)).toBe(valid);
  });
});

describe('validatePhrase', () => {
  it.each(VALID_BIP39_MNEMONICS)('accepts $label', ({ value }) => {
    expect(mnemonicService.validatePhrase(value)).toBe(true);
  });

  it.each([
    ['a bad checksum', ABANDON_ABOUT.replace('about', 'abandon')],
    ['11 words', ABANDON_ABOUT.split(' ').slice(1).join(' ')],
    ['13 words', `abandon ${ABANDON_ABOUT}`],
    ['a word outside the wordlist', ABANDON_ABOUT.replace('about', 'bitcoin')],
    ['upper-case words', ABANDON_ABOUT.toUpperCase()],
    ['a leading space', ` ${ABANDON_ABOUT}`],
    ['a trailing newline', `${ABANDON_ABOUT}\n`],
    ['a double space between words', ABANDON_ABOUT.replace(' ', '  ')],
    ['nothing in it', ''],
  ])('rejects a phrase with %s', (_label, phrase) => {
    expect(mnemonicService.validatePhrase(phrase)).toBe(false);
  });
});

describe('validateWord', () => {
  it.each<[string, boolean]>([
    ['abandon', true],
    ['zoo', true],
    [' Zoo\n', true],
    ['aband', false],
    ['abandon abandon', false],
    ['', false],
  ])('treats %j as a wordlist word: %s', (word, valid) => {
    expect(mnemonicService.validateWord(word)).toBe(valid);
  });
});

describe('getSuggestions', () => {
  it.each<[string, string[]]>([
    ['ac', ['act', 'acid', 'actor', 'access']],
    [' AC ', ['act', 'acid', 'actor', 'access']],
    ['bus', ['bus', 'busy', 'business']],
    ['zoo', ['zoo']],
    ['xyz', []],
    ['', []],
  ])('suggests for %j, shortest first and at most four: %j', (input, expected) => {
    expect(mnemonicService.getSuggestions(input)).toEqual(expected);
  });

  it('caps the suggestions at the requested limit', () => {
    expect(mnemonicService.getSuggestions('a', 2)).toEqual(['act', 'add']);
  });
});

describe('isUniqueCompletion', () => {
  it.each<[string, boolean]>([
    ['ZOO', true],
    ['busy', true],
    ['bus', false],
    ['aban', false],
    ['', false],
  ])('treats %j as a unique completion: %s', (value, unique) => {
    expect(mnemonicService.isUniqueCompletion(value)).toBe(unique);
  });
});

describe('getNextAvailableChars', () => {
  it.each<[string, string]>([
    ['', 'abcdefghijklmnopqrstuvwyz'],
    ['ab', 'ailosu'],
    [' AB ', 'ailosu'],
    ['act', 'ioru'],
    ['zoo', ''],
    ['xyz', ''],
  ])('offers after %j the letters %j', (input, letters) => {
    expect([...mnemonicService.getNextAvailableChars(input)].sort().join('')).toBe(letters);
  });
});
