import { t } from '../../i18n';

export type EulenDepositStatus =
  | 'canceled'
  | 'under_review'
  | 'depix_sent'
  | 'error'
  | 'refunded'
  | 'expired'
  | 'pending'
  | 'pending_pix2fa'
  | 'delayed'
  | 'unknown';

export interface EulenDeposit {
  depositId: number;
  eulenDepositId: string;
  status: EulenDepositStatus;
  /** Amount in BRL cents (e.g. 12999 = R$ 129,99) */
  amountBrlCents: number;
  depixAddress: string;
  qrCopyPaste?: string;
  qrImageUrl?: string;
  blockchainTxId?: string;
  created: string;
  modified: string;
}

export interface EulenDepositRequest {
  amountBrlCents: number;
  liquidDepixAddress: string;
}

export interface EulenDepositResponse {
  qrCopyPaste: string;
  qrImageUrl: string;
  depositId: number;
}

export interface EulenDepositsResponse {
  deposits: EulenDeposit[];
  count: number;
}

export interface EulenFeeCalculation {
  netAmountBrlCents: number;
  extraChargesBrlCents: number;
  grossAmountBrlCents: number;
}

/** User still needs to pay the QR — deposit can be resumed. */
const PENDING_USER_ACTION_STATUSES = new Set<EulenDepositStatus>(['pending']);

/** Payment submitted, provider is processing — no user action possible. */
const PENDING_PROVIDER_ACTION_STATUSES = new Set<EulenDepositStatus>([
  'under_review',
  'pending_pix2fa',
  'delayed',
  'unknown',
]);

export function isDepositPendingUserAction(status: EulenDepositStatus): boolean {
  return PENDING_USER_ACTION_STATUSES.has(status);
}

export function isDepositPendingProviderAction(status: EulenDepositStatus): boolean {
  return PENDING_PROVIDER_ACTION_STATUSES.has(status);
}

export type DepositChipVariant = 'normal' | 'success' | 'warning' | 'error';

export function getDepositStatusChipVariant(status: EulenDepositStatus): DepositChipVariant {
  switch (status) {
    case 'depix_sent':
      return 'success';
    case 'canceled':
    case 'error':
    case 'expired':
      return 'error';
    case 'refunded':
      return 'normal';
    default:
      return 'warning';
  }
}

export function getDepositStatusLabel(status: EulenDepositStatus): string {
  switch (status) {
    case 'pending':
      return t('pending');
    case 'pending_pix2fa':
      return t('depixDepositStatusPendingPix2fa');
    case 'under_review':
      return t('depixDepositStatusUnderReview');
    case 'depix_sent':
      return t('completed');
    case 'canceled':
      return t('depixDepositStatusCanceled');
    case 'error':
      return t('failed');
    case 'refunded':
      return t('refunded');
    case 'expired':
      return t('expired');
    case 'delayed':
      return t('depixDepositStatusDelayed');
    case 'unknown':
      return t('unknown');
  }
}
