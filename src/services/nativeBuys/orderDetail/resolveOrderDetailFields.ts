import { getProviderHandler } from '../providers';
import { parseRampProvider, type RampOrderListItem } from '../types';
import { buildCommonOrderDetailFields } from './buildCommonOrderDetailFields';
import type { OrderDetailDestination, OrderDetailField, OrderDetailFieldContext } from './types';

const DEFAULT_DESTINATION_CURRENCY = 'BTC';

function handlerForOrder(order: RampOrderListItem) {
  const provider = parseRampProvider(order.providerId);
  return provider != null ? getProviderHandler(provider) : null;
}

export function resolveOrderDetailDestination(order: RampOrderListItem): OrderDetailDestination {
  const handler = handlerForOrder(order);
  const currencyCode = handler?.getDestinationCurrencyCode(order) ?? DEFAULT_DESTINATION_CURRENCY;

  return {
    amount: order.amountToReceiveBtc,
    currencyCode,
  };
}

export function resolveOrderDetailFields(
  order: RampOrderListItem,
  ctx: OrderDetailFieldContext,
): OrderDetailField[] {
  const commonFields = buildCommonOrderDetailFields(order, ctx);
  const handler = handlerForOrder(order);
  const providerFields = handler?.getOrderDetailFields(order, ctx) ?? [];

  return [...commonFields, ...providerFields];
}
