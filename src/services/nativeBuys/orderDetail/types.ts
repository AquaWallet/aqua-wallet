import type { TFunction } from 'i18next';
import type { TranslationKey } from '../../../i18n';
import type { AquaTheme } from '../../../theme/theme';
import type { formatRampPayAmount } from '../orderDisplay';
import type { RampOrder, RampOrderListItem } from '../types';

export type OrderDetailDateUtils = {
  transaction: (timestamp: number) => string;
};

export interface OrderDetailFieldContext {
  t: TFunction;
  theme: AquaTheme;
  date: OrderDetailDateUtils;
  copyToClipboard: (text: string, label: string) => void;
  /** Opens the order's checkoutUrl; a no-op when the order has none. */
  openCheckout: () => void;
  formatPayAmount: typeof formatRampPayAmount;
  /** Bound to the wallet's display unit and currency by the hook. */
  formatReceiveAmount: (
    amounts: Pick<RampOrder, 'amountToReceiveBtc'>,
    options?: { withTicker?: boolean },
  ) => string;
  /** Provider display name (handler `name`, not API slug). */
  getProviderDisplayName: (providerId: string) => string;
}

export type OrderDetailFieldAction = 'copy' | 'link' | 'value';

export interface OrderDetailField {
  key: string;
  labelKey: TranslationKey;
  value: string;
  /** Shown in the row when set; falls back to `value` */
  displayValue?: string;
  action?: OrderDetailFieldAction;
  onAction?: () => void;
  valueColor?: string;
}

export interface OrderDetailDestination {
  amount: string;
  currencyCode: string;
}

export type OrderDetailFieldBuilder = (
  order: RampOrderListItem,
  ctx: OrderDetailFieldContext,
) => OrderDetailField[];
