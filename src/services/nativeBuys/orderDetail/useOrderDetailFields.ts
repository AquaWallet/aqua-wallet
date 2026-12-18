import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useLaunchUrl } from '../../../hooks/useLaunchUrl';
import { useAquaTheme } from '../../../theme/theme';
import { useUtils } from '../../utils/useUtils';
import {
  formatRampPayAmount,
  formatRampReceiveAmount,
  rampReceiveUnitLabel,
} from '../orderDisplay';
import { getProviderName } from '../providers';
import type { RampOrderListItem } from '../types';
import {
  resolveOrderDetailDestination,
  resolveOrderDetailFields,
} from './resolveOrderDetailFields';
import type { OrderDetailField, OrderDetailFieldContext } from './types';

export interface UseOrderDetailFieldsOptions {
  /** From the screen, so this hook stays free of UI (component) deps. */
  copyToClipboard: (text: string, label: string) => void;
}

export interface UseOrderDetailFieldsResult {
  fields: OrderDetailField[];
  destinationAmountDisplay: string;
  destinationUnitLabel: string;
}

/**
 * Builds common + provider-specific order detail rows for the order detail screen.
 * Owns translation/theme/utils/copy/link context; providers contribute extras via
 * `NativeBuysProviderHandler.getOrderDetailFields`.
 */
export function useOrderDetailFields(
  order: RampOrderListItem,
  { copyToClipboard }: UseOrderDetailFieldsOptions,
): UseOrderDetailFieldsResult {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { date, displayUnit, currency } = useUtils();
  const openCheckout = useLaunchUrl(order.checkoutUrl);

  const fieldContext = useMemo<OrderDetailFieldContext>(
    () => ({
      t,
      theme,
      date,
      copyToClipboard,
      openCheckout,
      formatPayAmount: formatRampPayAmount,
      formatReceiveAmount: (amounts, options) =>
        formatRampReceiveAmount(amounts, displayUnit, currency, options),
      getProviderDisplayName: getProviderName,
    }),
    [copyToClipboard, currency, date, displayUnit, openCheckout, t, theme],
  );

  const fields = useMemo(
    () => resolveOrderDetailFields(order, fieldContext),
    [fieldContext, order],
  );

  const destination = resolveOrderDetailDestination(order);
  const receivesBtc = destination.currencyCode.toUpperCase() === 'BTC';

  return {
    fields,
    destinationAmountDisplay: receivesBtc
      ? formatRampReceiveAmount(order, displayUnit, currency, { withTicker: false })
      : destination.amount,
    destinationUnitLabel: receivesBtc
      ? rampReceiveUnitLabel(displayUnit)
      : destination.currencyCode,
  };
}
