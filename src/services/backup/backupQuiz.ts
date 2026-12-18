import { generateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';

const QUESTION_COUNT = 4;
const RANGE_SIZE = 3;
const OPTIONS_PER_QUESTION = 3;
const MNEMONIC_LENGTH = 12;
const MNEMONIC_STRENGTH_BITS = 128;

export const BACKUP_QUIZ_QUESTION_COUNT = QUESTION_COUNT;
export const BACKUP_QUIZ_OPTIONS_PER_QUESTION = OPTIONS_PER_QUESTION;

export interface QuizQuestion {
  position: number;
  options: string[];
  correctIndex: number;
}

export interface QuizChallenge {
  questions: QuizQuestion[];
}

export function generateQuiz(mnemonic: string[]): QuizChallenge {
  if (mnemonic.length !== MNEMONIC_LENGTH) {
    throw new Error(
      `Backup quiz requires a ${MNEMONIC_LENGTH}-word mnemonic, got ${mnemonic.length}`,
    );
  }

  const selectedIndices: number[] = [];
  for (let range = 0; range < QUESTION_COUNT; range++) {
    const base = range * RANGE_SIZE;
    selectedIndices.push(base + Math.floor(Math.random() * RANGE_SIZE));
  }

  const decoyMnemonic = generateMnemonic(wordlist, MNEMONIC_STRENGTH_BITS).split(' ');

  const questions: QuizQuestion[] = selectedIndices.map(wordIndex => {
    const correctWord = mnemonic[wordIndex];
    const decoys = pickDecoys(decoyMnemonic, correctWord, OPTIONS_PER_QUESTION - 1);

    const insertionIndex = Math.floor(Math.random() * OPTIONS_PER_QUESTION);
    const options = [...decoys];
    options.splice(insertionIndex, 0, correctWord);

    return {
      position: wordIndex + 1,
      options,
      correctIndex: insertionIndex,
    };
  });

  return { questions };
}

export async function loadQuizForWallet(
  walletId: string,
  getMnemonic: (walletId: string) => Promise<string[] | null>,
): Promise<QuizChallenge | null> {
  const words = await getMnemonic(walletId);
  if (!words || words.length !== MNEMONIC_LENGTH) {
    return null;
  }
  return generateQuiz(words);
}

export function validateQuiz(challenge: QuizChallenge, selected: number[]): boolean {
  if (selected.length !== challenge.questions.length) {
    return false;
  }
  return challenge.questions.every((q, i) => selected[i] === q.correctIndex);
}

function pickDecoys(pool: string[], exclude: string, count: number): string[] {
  const candidates = pool.filter(w => w !== exclude);
  const decoys: string[] = [];

  const available = [...candidates];
  while (decoys.length < count && available.length > 0) {
    const idx = Math.floor(Math.random() * available.length);
    decoys.push(available[idx]);
    available.splice(idx, 1);
  }

  while (decoys.length < count) {
    const candidate = wordlist[Math.floor(Math.random() * wordlist.length)];
    if (candidate !== exclude && !decoys.includes(candidate)) {
      decoys.push(candidate);
    }
  }

  return decoys;
}
