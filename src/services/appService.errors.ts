import type { ErrorLocalizationContext, LocalizableError } from './errors/LocalizableError';

/**
 * Thrown by AppService.addWallet when the mnemonic being added/restored
 * resolves to a wallet ID that's already stored on-device.
 */
export class WalletAlreadyExistsError extends Error implements LocalizableError {
  constructor(readonly walletId: string) {
    super(`Wallet already exists: ${walletId}`);
    this.name = 'WalletAlreadyExistsError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('restoreReviewWalletAlreadyAddedMessage');
  }
}

/**
 * Thrown by AppService.addWallet when the device already holds MAX_WALLETS stored wallets.
 */
export class WalletLimitReachedError extends Error implements LocalizableError {
  constructor() {
    super('Maximum wallet limit reached');
    this.name = 'WalletLimitReachedError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('walletLimitReached');
  }
}
