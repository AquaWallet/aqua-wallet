import type { TFunction } from 'i18next';
import type { TranslationKey } from '../../i18n';
import type { AquaThemeColors } from '../../theme/colors';

const STATUS_LABEL_KEYS: Record<string, TranslationKey> = {
  pending_payment: 'nativeBuysStatusPendingPayment',
  processing: 'processing',
  completed: 'completed',
  failed: 'failed',
  expired: 'expired',
  checkout_pending: 'nativeBuysStatusCheckoutPending',
};

export function getRampOrderStatusLabel(status: string, t: TFunction): string {
  const key = STATUS_LABEL_KEYS[status.toLowerCase()];
  return key ? t(key) : status;
}

export function getRampOrderStatusColor(status: string, colors: AquaThemeColors): string {
  switch (status.toLowerCase()) {
    case 'completed':
      return colors.accentSuccess;
    case 'failed':
    case 'expired':
      return colors.accentDanger;
    case 'pending_payment':
    case 'checkout_pending':
      return colors.accentWarning;
    case 'processing':
      return colors.accentBrand;
    default:
      return colors.textSecondary;
  }
}

export function formatProviderName(providerId: string): string {
  return providerId.replace(/[_-]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}
