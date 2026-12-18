import { truncateString } from '../../swap/swapOrderUtils';
import { getRampOrderStatusColor, getRampOrderStatusLabel } from '../orderStatusUtils';
import type { RampOrderListItem } from '../types';
import type { OrderDetailField, OrderDetailFieldContext } from './types';

export function buildCommonOrderDetailFields(
  order: RampOrderListItem,
  ctx: OrderDetailFieldContext,
): OrderDetailField[] {
  const { t, theme, date, copyToClipboard, openCheckout, formatPayAmount, getProviderDisplayName } =
    ctx;
  const statusLabel = getRampOrderStatusLabel(order.orderStatus, t);
  const statusColor = getRampOrderStatusColor(order.orderStatus, theme.colors);
  const createdLabel = date.transaction(new Date(order.createdAt).getTime());

  const fields: OrderDetailField[] = [
    {
      key: 'status',
      labelKey: 'status',
      value: statusLabel,
      valueColor: statusColor,
      action: 'value',
    },
    {
      key: 'provider',
      labelKey: 'provider',
      value: getProviderDisplayName(order.providerId),
      action: 'value',
    },
    {
      key: 'created',
      labelKey: 'created',
      value: createdLabel,
      action: 'value',
    },
    {
      key: 'from',
      labelKey: 'from',
      value: order.currencyToPay,
      action: 'value',
    },
    {
      key: 'amountToPay',
      labelKey: 'nativeBuysAmountToPay',
      value: formatPayAmount(order),
      action: 'value',
    },
  ];

  if (order.orderId != null) {
    const orderId = order.orderId;
    fields.push({
      key: 'orderId',
      labelKey: 'orderId',
      value: orderId,
      displayValue: truncateString(orderId, 28),
      action: 'copy',
      onAction: () => copyToClipboard(orderId, t('orderId')),
    });
  }

  if (order.orderIdOnProvider != null) {
    const orderIdOnProvider = order.orderIdOnProvider;
    fields.push({
      key: 'providerOrderId',
      labelKey: 'nativeBuysProviderOrderId',
      value: orderIdOnProvider,
      displayValue: truncateString(orderIdOnProvider, 28),
      action: 'copy',
      onAction: () => copyToClipboard(orderIdOnProvider, t('nativeBuysProviderOrderId')),
    });
  }

  fields.push({
    key: 'destination',
    labelKey: 'destinationAddress',
    value: order.destinationWalletAddress,
    displayValue: truncateString(order.destinationWalletAddress, 28),
    action: 'copy',
    onAction: () => copyToClipboard(order.destinationWalletAddress, t('destinationAddress')),
  });

  if (order.checkoutUrl != null) {
    const checkoutUrl = order.checkoutUrl;
    fields.push({
      key: 'checkout',
      labelKey: 'nativeBuysOpenCheckout',
      value: checkoutUrl,
      action: 'link',
      onAction: openCheckout,
      valueColor: theme.colors.accentBrand,
    });
  }

  return fields;
}
