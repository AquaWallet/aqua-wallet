import type { ErrorLocalizationContext, LocalizableError } from '../../errors/LocalizableError';

export class GiftCardInvoiceExpiredError extends Error implements LocalizableError {
  constructor() {
    super('Gift card invoice expired before it was paid');
    this.name = 'GiftCardInvoiceExpiredError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('giftCardInvoiceExpired');
  }
}

export class GiftCardInvoiceAlreadyPaidError extends Error implements LocalizableError {
  constructor(swapOrderId: string) {
    super(`Gift card invoice already has a swap: ${swapOrderId}`);
    this.name = 'GiftCardInvoiceAlreadyPaidError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('giftCardInvoiceAlreadyPaid');
  }
}

export class GiftCardPriceChangedError extends Error implements LocalizableError {
  constructor(quoted: number, ordered: number) {
    super(`Gift card order asks for ${ordered} sats against a ${quoted} sat quote`);
    this.name = 'GiftCardPriceChangedError';
  }

  toLocalizedMessage({ t }: ErrorLocalizationContext): string {
    return t('giftCardPriceChanged');
  }
}
