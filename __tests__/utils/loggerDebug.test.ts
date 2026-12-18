import { logger } from '../../src/utils/logger';

const globalRef = globalThis as unknown as { __DEV__: boolean };
const originalDev = globalRef.__DEV__;

beforeEach(() => {
  jest.spyOn(console, 'debug').mockImplementation(() => undefined);
  logger.clearHistory();
});

afterEach(() => {
  globalRef.__DEV__ = originalDev;
  jest.restoreAllMocks();
});

it('keeps debug lines out of the exported history in release builds', () => {
  globalRef.__DEV__ = false;
  logger.debug('Test', 'debug detail', { amount: 123 });
  expect(logger.getHistory()).not.toContain('debug detail');
  expect(console.debug).not.toHaveBeenCalled();
});

it('records debug lines in dev builds', () => {
  globalRef.__DEV__ = true;
  logger.debug('Test', 'debug detail');
  expect(logger.getHistory()).toContain('debug detail');
});
