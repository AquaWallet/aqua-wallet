import { t } from '../../i18n';

export type EulenDepositStatus =
  | 'canceled'
  | 'under_review'
  | 'under_bank_review'
  | 'approved'
  | 'depix_sent'
  | 'error'
  | 'refunded'
  | 'expired'
  | 'pending'
  | 'pending_pix2fa'
  | 'delayed'
  | 'will_refund'
  | 'unknown'
  | 'not_found';

export interface EulenDeposit {
  depositId: number;
  eulenDepositId: string;
  status: EulenDepositStatus;
  /** PIX the user was asked to pay, in BRL cents (e.g. 12999 = R$ 129,99). */
  amountBrlCents: number;
  depixAddress: string;
  depixSplitAddress?: string | null;
  depixSplitFeePercent?: string | null;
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

export interface EulenDepositStatusResponse {
  depositId: number;
  status: EulenDepositStatus;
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

export interface EulenUserInfo {
  dailyVolumeInCents: number;
  maxDailyInCents: number;
  isBlocked: boolean;
  dailyLimitResetTime: string;
}

export type EulenKycSessionStatus =
  | 'created'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'expired'
  | 'not_found'
  | 'cancelled'
  | 'identity_conflict';

export interface EulenKycSessionRequest {
  verificationMethods: ['pix'];
  amountBrlCents: number;
  destinationWallet: string;
}

export interface EulenKycSessionResponse {
  sessionId: string;
  status: string;
  verificationUrl: string;
  verificationMethods: string[];
}

export interface EulenKycConfirmResponse {
  sessionId: string;
  sessionStatus: EulenKycSessionStatus;
  verificationStatus: string | null;
  euid: string | null;
}

/** PIX amount that opens a verification session. 6 BRL is the smallest amount we have seen succeed. */
export const DEFAULT_KYC_PIX_CENTS = 600;

export const MAX_KYC_PIX_CENTS = 10_000_000;

/** While the QR screen is open and the deposit is still moving. */
export const DEPOSIT_STATUS_POLL_MS = 10_000;

const PENDING_USER_ACTION_STATUSES = new Set<EulenDepositStatus>(['pending']);

const PENDING_PROVIDER_ACTION_STATUSES = new Set<EulenDepositStatus>([
  'under_review',
  'under_bank_review',
  'approved',
  'pending_pix2fa',
  'delayed',
  'will_refund',
  'unknown',
]);

/** Stop the fast poll. `depix_sent` is not here: a later PIX refund can move it to `refunded`. */
const TERMINAL_POLL_STATUSES = new Set<EulenDepositStatus>([
  'refunded',
  'canceled',
  'error',
  'expired',
  'not_found',
]);

export function isDepositPendingUserAction(status: EulenDepositStatus): boolean {
  return PENDING_USER_ACTION_STATUSES.has(status);
}

export function isDepositPendingProviderAction(status: EulenDepositStatus): boolean {
  return PENDING_PROVIDER_ACTION_STATUSES.has(status);
}

export function isDepositTerminalForPolling(status: EulenDepositStatus): boolean {
  return TERMINAL_POLL_STATUSES.has(status);
}

/** DePix has left for the user's address. `approved` is not this: the PIX was accepted, nothing was sent. */
export function isDepositCredited(status: EulenDepositStatus): boolean {
  return status === 'depix_sent';
}

export function isDepositFailed(status: EulenDepositStatus): boolean {
  return isDepositTerminalForPolling(status);
}

/** Keep the 10s loop. A credited deposit is refreshed on open and on foreground, not on this loop. */
export function shouldPollDepositStatus(status: EulenDepositStatus): boolean {
  return !isDepositTerminalForPolling(status) && status !== 'depix_sent';
}

export function getDepositStatusLabel(status: EulenDepositStatus): string {
  switch (status) {
    case 'pending':
      return t('pending');
    case 'pending_pix2fa':
      return t('depixDepositStatusPendingPix2fa');
    case 'under_review':
      return t('depixDepositStatusUnderReview');
    case 'under_bank_review':
      return t('depixDepositStatusUnderBankReview');
    case 'approved':
      return t('depixDepositStatusApproved');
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
    case 'will_refund':
      return t('depixDepositStatusWillRefund');
    case 'not_found':
      return t('depixDepositStatusNotFound');
    case 'unknown':
      return t('unknown');
    default:
      return t('unknown');
  }
}
