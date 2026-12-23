import { swapOrderStorage } from '../../swap/SwapOrderStorage';
import { swapService } from '../../swap/SwapService';
import { AssetId } from '../../wallet/types';
import { LightningPaymentMethod } from './LightningPaymentMethod';
import { GiftCardPaymentMethodId, type GiftCardPaymentMethod } from './types';

/** Providers list only method ids, so loading a provider never loads the wallet or swap services. */
export const giftCardPaymentMethods: Record<GiftCardPaymentMethodId, GiftCardPaymentMethod> = {
  [GiftCardPaymentMethodId.LIGHTNING]: new LightningPaymentMethod(
    [AssetId.LIGHTNING],
    swapService,
    swapOrderStorage,
  ),
};

export * from './errors';
export * from './types';
