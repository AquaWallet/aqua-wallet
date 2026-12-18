import { useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { nativeBuysService } from '../NativeBuysService';
import { resolveOrderSuccessRoute } from '../resolveOrderSuccessRoute';
import { useAppNavigation } from '../../../navigation';
import { useWallet } from '../../wallet/hooks/useWallet';
import { AssetId } from '../../wallet/types';
import { logger } from '../../../utils/logger';
import type { CurrencyCode } from '../../utils/types';

const LOG_TAG = 'useNativeBuysOrderConfirm';

interface UseNativeBuysOrderConfirmParams {
  canOrder: boolean;
  fiatCurrency: CurrencyCode | null;
  region: string | null;
  fiatAmount: number;
  provider: string;
  paymentMethod: string;
}

// Mirrors ConfirmationSliderState (src/components/send/ConfirmationSlider) — services
// can't import from components, so this is kept structurally identical instead.
export interface UseNativeBuysOrderConfirmResult {
  handleConfirm: () => Promise<void>;
  isPlacingOrder: boolean;
  orderError: string | null;
  sliderState: 'initial' | 'inProgress' | 'completed' | 'error';
}

export function useNativeBuysOrderConfirm({
  canOrder,
  fiatCurrency,
  region,
  fiatAmount,
  provider,
  paymentMethod,
}: UseNativeBuysOrderConfirmParams): UseNativeBuysOrderConfirmResult {
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { getReceiveAddress } = useWallet();

  const [sliderState, setSliderState] =
    useState<UseNativeBuysOrderConfirmResult['sliderState']>('initial');
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);

  const handleConfirm = useCallback(async () => {
    if (!canOrder || !fiatCurrency || !region || paymentMethod.length === 0) {
      setSliderState('initial');
      return;
    }
    setSliderState('inProgress');
    setIsPlacingOrder(true);
    setOrderError(null);
    try {
      const addressResult = await getReceiveAddress(AssetId.BTC);
      const address = addressResult?.address;
      if (!address) throw new Error('No BTC address available');
      const order = await nativeBuysService.createOrder({
        provider,
        region,
        currency: fiatCurrency,
        amount: fiatAmount.toFixed(2),
        paymentMethod,
        address,
      });
      setSliderState('completed');
      navigation.navigate(resolveOrderSuccessRoute(provider), { order });
    } catch (err) {
      logger.error(LOG_TAG, 'Order creation failed', err);
      setSliderState('initial');
      setOrderError(t('nativeBuysOrderError'));
    } finally {
      setIsPlacingOrder(false);
    }
  }, [
    canOrder,
    fiatCurrency,
    region,
    getReceiveAddress,
    provider,
    fiatAmount,
    paymentMethod,
    navigation,
    t,
  ]);

  return { handleConfirm, isPlacingOrder, orderError, sliderState };
}
