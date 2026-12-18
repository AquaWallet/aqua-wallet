import type { ErrorLocalizationContext, LocalizableError } from '../errors/LocalizableError';

/** The selected quote names a provider this build has no handler for. */
export class NativeBuysUnsupportedProviderError extends Error implements LocalizableError {
  constructor(provider: string) {
    super(`No native buys handler for provider ${provider}`);
    this.name = 'NativeBuysUnsupportedProviderError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('nativeBuysSubmitError');
  }
}
