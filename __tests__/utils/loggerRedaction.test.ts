import { wrapLwkError } from '../../src/services/lwk/LwkError';
import { logger } from '../../src/utils/logger';
import { expectNoSecretsLogged } from '../kit/helpers';

// Public BIP39 test vector, unsafe for funds.
const PHRASE = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const WORDS = PHRASE.split(' ');

const uniffiError = (msg: string) =>
  Object.assign(new Error('LwkError.Generic'), { tag: 'Generic', inner: Object.freeze({ msg }) });

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  logger.clearHistory();
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('keeps a recovery phrase out of the exported log and the console', () => {
  logger.error('Test', `Login failed for ${WORDS.slice(0, 9).join(' ')}`);
  logger.error('Test', 'Wrapped:', wrapLwkError(uniffiError(`bad input ${PHRASE}`), 'login'));
  logger.error('Test', 'Nested:', { cause: uniffiError(PHRASE), mnemonic: 'held secret' });
  logger.error('Test', 'As a list:', WORDS);

  expectNoSecretsLogged(['legal winner thank', 'held secret']);
  const printed = jest.mocked(console.error).mock.calls.flat().join('\n');
  expect(printed).not.toContain('legal winner thank');
});
