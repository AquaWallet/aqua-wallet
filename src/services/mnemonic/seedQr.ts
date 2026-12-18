import { mnemonicService } from './MnemonicService';

const SEED_QR_LENGTH = 48;
const CHUNK_SIZE = 4;
const SEED_QR_PATTERN = /^\d{48}$/;

/**
 * Encode a list of BIP39 words into a CompactSeedQR digit-string.
 * Each word maps to its wordlist index (0–2047), zero-padded to 4 digits.
 * 12 words → 48-char string, 24 words → 96-char string.
 *
 * @returns 48/96-char digit string on success, `null` if any word is not in the wordlist
 */
export function encodeCompactSeedQr(words: string[]): string | null {
  if (!words.length) return null;

  const wordlist = mnemonicService.getWordList();
  let result = '';

  for (const word of words) {
    const index = wordlist.indexOf(word);
    if (index === -1) return null;
    result += index.toString().padStart(CHUNK_SIZE, '0');
  }

  return result;
}

/**
 * Decode a 12-word CompactSeedQR digit-string into BIP39 words.
 * Each 4-digit chunk is a wordlist index (0–2047), zero-padded.
 *
 * @returns 12 BIP39 words on success, `null` on any format error
 */
export function decodeCompactSeedQr(raw: string): string[] | null {
  if (!raw) return null;

  const trimmed = raw.trim();
  if (!SEED_QR_PATTERN.test(trimmed)) return null;

  const wordlist = mnemonicService.getWordList();
  const words: string[] = [];

  for (let i = 0; i < SEED_QR_LENGTH; i += CHUNK_SIZE) {
    const index = parseInt(trimmed.slice(i, i + CHUNK_SIZE), 10);
    if (index > 2047) return null;
    words.push(wordlist[index]);
  }

  return words;
}
