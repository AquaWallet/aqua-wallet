/**
 * The one dispatcher between a caught error and what a screen shows for it.
 */

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('../../src/services/utils/useUtils', () => ({
  useUtils: () => ({ format: { crypto: (amount: number) => `${amount} sats` } }),
}));

import { renderHook } from '@testing-library/react-native';
import { useErrorMessage } from '../../src/services/errors/useErrorMessage';
import { GdkError } from '../../src/services/gdk/errors';
import type {
  ErrorLocalizationContext,
  LocalizableError,
} from '../../src/services/errors/LocalizableError';

/** An error that renders itself, the way SwapProviderError does. */
class SpeakingError extends Error implements LocalizableError {
  constructor(private readonly key: string, private readonly rawDetail?: string) {
    super(rawDetail ?? key);
  }
  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t(this.key);
  }
  toLocalizedDetail(): string | undefined {
    return this.rawDetail;
  }
}

const hook = async () => (await renderHook(() => useErrorMessage())).result.current;

describe('useErrorMessage.formatErrorSheet', () => {
  it('lets a self-localizing error speak in the headline, with its detail underneath', async () => {
    const sheet = (await hook()).formatErrorSheet(
      new SpeakingError('errorSwapFailed', 'HTTP 400: bad amount'),
    );

    expect(sheet).toEqual({ message: 'errorSwapFailed', detail: 'HTTP 400: bad amount' });
  });

  it('keeps the generic headline for an error nobody localized, and its text under Details', async () => {
    const sheet = (await hook()).formatErrorSheet(new Error('No payable fee option selected'));

    expect(sheet).toEqual({
      message: 'somethingWentWrongPeriod',
      detail: 'No payable fee option selected',
    });
  });

  it('keeps unmapped GDK text out of the headline, under Details', async () => {
    const raw = 'Electrum server error: {"code":-32003,"message":"unexpected"}';

    expect((await hook()).formatErrorSheet(new GdkError(raw))).toEqual({
      message: 'somethingWentWrongPeriod',
      detail: raw,
    });
  });

  it('says the network is busy when the Electrum server rate-limits, without its raw reply', async () => {
    const sheet = (await hook()).formatErrorSheet(
      new GdkError(
        'Electrum server error: {"code":-32002,"data":{"source":"electrs-electrum-proxy"},"message":"Blockstream Explorer API NOTICE"}',
      ),
    );

    expect(sheet).toEqual({ message: 'errorNetworkBusy', detail: undefined });
  });

  it('offers no detail when there is no text to copy', async () => {
    const { formatErrorSheet } = await hook();

    expect(formatErrorSheet(new Error(''))).toEqual({ message: 'somethingWentWrongPeriod' });
    expect(formatErrorSheet('a string')).toEqual({ message: 'somethingWentWrongPeriod' });
  });
});

describe('useErrorMessage.formatError', () => {
  it('still hands a plain error its own message, for single-slot surfaces', async () => {
    expect((await hook()).formatError(new Error('Failed to get claim address'))).toBe(
      'Failed to get claim address',
    );
    expect((await hook()).formatError(undefined)).toBe('somethingWentWrong');
  });
});
