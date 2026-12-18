import type { AquaThemeColors } from '../../theme/colors';
import { SwapOrderStatus, SwapOrderErrorMessage, ServiceType, SwapType } from './types';
import { SIDESHIFT_ORDERS_URL, CHANGELLY_TRACK_URL } from '../../config/urls';
import type { SwapOrder, PegStatusTransaction } from '../database/models/SwapOrder';
import { t } from '../../i18n';

export function getStatusLabel(status: string): string {
  switch (status) {
    case SwapOrderStatus.WAITING:
      return t('swapOrderStatusWaitingForDeposit');
    case SwapOrderStatus.PROCESSING:
      return t('processing');
    case SwapOrderStatus.EXCHANGING:
      return t('swapStatusExchanging');
    case SwapOrderStatus.SENDING:
      return t('sending');
    case SwapOrderStatus.COMPLETED:
      return t('completed');
    case SwapOrderStatus.ABANDONED:
    case SwapOrderStatus.FAILED:
      return t('failed');
    case SwapOrderStatus.REFUNDING:
      return t('refunding');
    case SwapOrderStatus.REFUNDED:
      return t('refunded');
    case SwapOrderStatus.EXPIRED:
      return t('expired');
    case SwapOrderStatus.INVALID:
      return t('swapOrderStatusInvalid');
    default:
      return t('unknown');
  }
}

export function getStatusColor(status: string, colors: AquaThemeColors): string {
  switch (status) {
    case SwapOrderStatus.COMPLETED:
      return colors.accentSuccess;
    case SwapOrderStatus.ABANDONED:
    case SwapOrderStatus.FAILED:
    case SwapOrderStatus.EXPIRED:
    case SwapOrderStatus.INVALID:
      return colors.accentDanger;
    case SwapOrderStatus.REFUNDING:
    case SwapOrderStatus.REFUNDED:
      return colors.accentWarning;
    default:
      return colors.accentBrand;
  }
}

const FAILED_STATUSES = new Set<string>([
  SwapOrderStatus.ABANDONED,
  SwapOrderStatus.FAILED,
  SwapOrderStatus.REFUNDING,
  SwapOrderStatus.REFUNDED,
  SwapOrderStatus.EXPIRED,
  SwapOrderStatus.INVALID,
]);

// SideSwap tx-state priority for a peg order's deposits: Done > Processing > Detected > InsufficientAmount.
function getConsolidatedPegTxState(order: SwapOrder): PegStatusTransaction['txState'] | null {
  const txs = order.pegStatusJson?.transactions;
  if (!txs?.length) return null;
  const priority: PegStatusTransaction['txState'][] = [
    'Done',
    'Processing',
    'Detected',
    'InsufficientAmount',
  ];
  return priority.find(state => txs.some(t => t.txState === state)) ?? null;
}

export function isSwapOrderFailed(order: SwapOrder): boolean {
  // Peg orders never reach a terminal `status` for an insufficient-amount deposit —
  // that sub-state only ever shows up inside pegStatusJson.
  if (order.isPegOrder) {
    return (
      FAILED_STATUSES.has(order.status) || getConsolidatedPegTxState(order) === 'InsufficientAmount'
    );
  }
  return FAILED_STATUSES.has(order.status);
}

/** A Lightning order whose saved secrets cannot settle its swap: nothing claims or refunds it. */
export function hasMismatchedSwapSecrets(
  order: Pick<SwapOrder, 'status' | 'errorMessage'>,
): boolean {
  return (
    order.status === SwapOrderStatus.FAILED &&
    order.errorMessage === SwapOrderErrorMessage.SWAP_SECRETS_MISMATCH
  );
}

export function getServiceDisplayName(serviceType: string): string {
  switch (serviceType) {
    case ServiceType.SIDESWAP:
      return 'SideSwap';
    case ServiceType.BOLTZ:
      return 'Boltz';
    case ServiceType.SIDESHIFT:
      return 'SideShift';
    case ServiceType.CHANGELLY:
      return 'Changelly';
    default:
      return serviceType;
  }
}

/**
 * Provider name for an order, preferring the one stamped on it.
 *
 * History has to name whoever actually served a swap, so the stored name wins
 * over anything derived from the service type. A row without one predates the
 * column, and Boltz is the only Lightning provider such a row can have used -
 * which is exactly what the service-type fallback returns.
 */
export function getOrderProviderName(
  order: Pick<SwapOrder, 'serviceType' | 'lnProviderName'>,
): string {
  return order.lnProviderName ?? getServiceDisplayName(order.serviceType);
}

export function getSwapTypeLabel(swapType: string): string {
  switch (swapType) {
    case SwapType.PEG_IN:
      return t('swapTypeLabelPegIn');
    case SwapType.PEG_OUT:
      return t('swapTypeLabelPegOut');
    case SwapType.ATOMIC_SWAP:
      return t('swap');
    case SwapType.LIGHTNING_SWAP:
      return t('lightning');
    case SwapType.CROSS_CHAIN_SWAP:
      return t('swapTypeLabelCrossChain');
    default:
      return t('swap');
  }
}

/**
 * Get provider order tracking URL for cross-chain swaps.
 * Fully derivable from serviceType and orderId — never needs to be stored.
 */
export function getProviderOrderUrl(serviceType: string, orderId: string): string | null {
  switch (serviceType) {
    case ServiceType.SIDESHIFT:
      return `${SIDESHIFT_ORDERS_URL}/${orderId}`;
    case ServiceType.CHANGELLY:
      return `${CHANGELLY_TRACK_URL}/${orderId}`;
    default:
      return null;
  }
}

/** Our own stored messages are translated; a provider's own text is shown as it wrote it. */
export function formatOrderErrorMessage(message: string): string {
  switch (message) {
    case SwapOrderErrorMessage.ORDER_NOT_FOUND:
      return t('swapOrderErrorNotFoundByProvider');
    case SwapOrderErrorMessage.ORDER_ID_REJECTED:
      return t('swapOrderErrorIdRejected');
    case SwapOrderErrorMessage.SWAP_ID_NOT_FOUND:
      return t('swapOrderErrorSwapIdNotFound');
    case SwapOrderErrorMessage.SWAP_SECRETS_MISMATCH:
      return t('swapOrderDetailSettlementFailed');
    default:
      return message;
  }
}

export function truncateString(str: string | undefined, maxLength = 24): string {
  if (!str) return '-';
  if (str.length <= maxLength) return str;
  const halfLen = Math.floor((maxLength - 3) / 2);
  return `${str.slice(0, halfLen)}...${str.slice(-halfLen)}`;
}

export function truncateOrderId(orderId: string): string {
  if (orderId.length <= 16) return orderId;
  return `${orderId.slice(0, 8)}...${orderId.slice(-4)}`;
}

export const GHOST_ID_PREFIX = 'ghost_';

/**
 * Synthetic transaction id for a swap with no on-chain tx yet. Also the key a note typed
 * on a ghost row is stored under, so re-key and row builders must agree on it exactly.
 */
export function ghostTxId(order: SwapOrder): string {
  return order.isPegOrder
    ? `${GHOST_ID_PREFIX}peg_${order.orderId}`
    : `${GHOST_ID_PREFIX}swap_${order.orderId}`;
}
