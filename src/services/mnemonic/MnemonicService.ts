import * as bip39 from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { HDKey } from '@scure/bip32';

export type ValidationState = 'none' | 'valid' | 'invalid';

class MnemonicService {
  private readonly bip39Words: readonly string[] = wordlist;

  /**
   * Validate a single word against BIP39 word list
   * Uses binary search since wordlist is sorted alphabetically - O(log n)
   */
  validateWord(word: string): boolean {
    const normalized = word.toLowerCase().trim();

    let left = 0;
    let right = this.bip39Words.length - 1;

    while (left <= right) {
      const mid = Math.floor((left + right) / 2);
      const midWord = this.bip39Words[mid];

      if (midWord === normalized) {
        return true;
      } else if (midWord < normalized) {
        left = mid + 1;
      } else {
        right = mid - 1;
      }
    }

    return false;
  }

  /**
   * Get word suggestions for a partial word, shortest match first.
   *
   * Sorting by length before the cap is deliberate: it surfaces exact/short
   * matches like "act"/"acid" that would otherwise be crowded out of the limited
   * result by longer alphabetical-first words ("access", "accident"…).
   *
   * @returns Matching words, shortest first, capped to limit
   */
  getSuggestions(input: string, limit: number = 4): string[] {
    if (!input) {
      return [];
    }

    const normalized = input.toLowerCase().trim();

    let left = 0;
    let right = this.bip39Words.length - 1;
    let firstMatch = -1;

    while (left <= right) {
      const mid = Math.floor((left + right) / 2);
      const word = this.bip39Words[mid];

      if (word.startsWith(normalized)) {
        firstMatch = mid;
        right = mid - 1; // Continue searching left for the first match
      } else if (word < normalized) {
        left = mid + 1;
      } else {
        right = mid - 1;
      }
    }

    if (firstMatch === -1) {
      return [];
    }

    // Matches are contiguous because the wordlist is sorted, so a single scan
    // can stop at the first non-match.
    const matches: string[] = [];
    for (let i = firstMatch; i < this.bip39Words.length; i++) {
      const word = this.bip39Words[i];
      if (!word.startsWith(normalized)) {
        break;
      }
      matches.push(word);
    }

    // Tiebreak alphabetically so equal-length words keep wordlist order without
    // relying on Array.sort being stable.
    return matches
      .sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))
      .slice(0, limit);
  }

  isUniqueCompletion(value: string): boolean {
    return this.validateWord(value) && this.getSuggestions(value, 2).length === 1;
  }

  /**
   * Get next available characters for keyboard highlighting
   * Uses binary search since wordlist is sorted alphabetically - O(log n) + O(k)
   *
   * @example
   * getNextAvailableChars("ab") // → Set { 'a', 'i', 'l', 'o', 's' }
   * // (from "abandon", "ability", "able", "about", "above", "absent", "absorb", "abstract")
   */
  getNextAvailableChars(input: string): Set<string> {
    if (!input) {
      const firstLetters = new Set<string>();
      this.bip39Words.forEach(word => {
        if (word.length > 0) {
          firstLetters.add(word[0]);
        }
      });

      return firstLetters;
    }

    const normalized = input.toLowerCase().trim();
    const nextChars = new Set<string>();

    let left = 0;
    let right = this.bip39Words.length - 1;
    let firstMatch = -1;

    while (left <= right) {
      const mid = Math.floor((left + right) / 2);
      const word = this.bip39Words[mid];

      if (word.startsWith(normalized)) {
        firstMatch = mid;
        right = mid - 1; // Continue searching left for the first match
      } else if (word < normalized) {
        left = mid + 1;
      } else {
        right = mid - 1;
      }
    }

    if (firstMatch === -1) {
      return nextChars;
    }

    for (let i = firstMatch; i < this.bip39Words.length; i++) {
      const word = this.bip39Words[i];

      if (!word.startsWith(normalized)) {
        break;
      }

      if (word.length > normalized.length) {
        nextChars.add(word[normalized.length]);
      }
    }

    return nextChars;
  }

  validatePhrase(phrase: string): boolean {
    return bip39.validateMnemonic(phrase, wordlist);
  }

  /**
   * Wallet ID = BIP32 master-key fingerprint of the mnemonic, as 8-char hex.
   *
   * PBKDF2 (2048 rounds) still runs on the JS thread (~1s block) — keep calls
   * behind a blocking processing screen.
   */
  async generateWalletId(mnemonic: string): Promise<string> {
    const seed = await bip39.mnemonicToSeed(mnemonic);
    const masterKey = HDKey.fromMasterSeed(seed);
    return masterKey.fingerprint.toString(16).padStart(8, '0');
  }

  isValidWalletId(walletId: string): boolean {
    return /^[0-9a-f]{8}$/i.test(walletId);
  }

  getWordList(): readonly string[] {
    return this.bip39Words;
  }
}

export const mnemonicService = new MnemonicService();
