export interface Sms4SatsCountry {
  id: string;
  name: string;
}

export enum Sms4SatsFlowState {
  SELECTION = 'selection',
  INVOICE = 'invoice',
  WAITING = 'waiting',
  COMPLETED = 'completed',
  FAILURE = 'failure',
}

export type Sms4SatsOrderStatus =
  | 'pending_payment'
  | 'paid'
  | 'allocating'
  | 'waiting_for_sms'
  | 'code_received'
  | 'settlement_pending'
  | 'release_pending'
  | 'expiring'
  | 'cancelling'
  | 'completed'
  | 'cancelled'
  | 'expired'
  | 'failed';
export const SMS4SATS_TERMINAL_STATUSES: readonly string[] = [
  'completed',
  'cancelled',
  'expired',
  'failed',
];

export interface Sms4SatsService {
  code: string;
  name: string;
}
export interface Sms4SatsCreateOrderRequest {
  country: string;
  service: string;
}
export interface Sms4SatsCheckoutIntent {
  idempotencyKey: string;
  country: Sms4SatsCountry;
  service: Sms4SatsService;
}
export interface Sms4SatsCreateOrderResponse {
  orderId: string;
  accessToken: string;
  invoice: string;
  priceSats: number;
  status: Sms4SatsOrderStatus | (string & {});
}

export interface Sms4SatsOrderSnapshot {
  orderId: string;
  status: Sms4SatsOrderStatus | (string & {});
  country: string;
  countryName?: string | null;
  countryCallingCode?: string | null;
  countryIsoCode?: string | null;
  service: string;
  priceSats: number;
  phoneNumber?: string;
  messages: { id: string; code?: string; content?: string; receivedAt?: string }[];
  createdAt: string;
  updatedAt?: string | null;
  paidAt?: string | null;
  expiresAt?: string | null;
  completedAt?: string | null;
  cancellation: { eligible: boolean; availableAt: string | null };
}

export interface Sms4SatsActiveOrder {
  orderId: string;
  walletId: string;
  invoice: string;
  accessToken: string;
  country: Sms4SatsCountry;
  service: Sms4SatsService;
  createdAt: number;
  priceSats: number;
  snapshot: Sms4SatsOrderSnapshot;
  paymentStarted: boolean;
  paymentRetrySwapId?: string;
  paymentNeedsNewInvoice?: boolean;
  archived?: boolean;
  recoveryRequired?: boolean;
}
export interface Sms4SatsWaitingData {
  code?: string;
}
export interface Sms4SatsState {
  flowState: Sms4SatsFlowState;
  countries: Sms4SatsCountry[];
  isLoadingCountries: boolean;
  selectedCountry: Sms4SatsCountry | null;
  services: Sms4SatsService[];
  isLoadingServices: boolean;
  selectedService: Sms4SatsService | null;
  quotedPriceSats: number | null;
  isLoadingPrice: boolean;
  priceLoadFailed: boolean;
  priceError: string | null;
  activeOrder: Sms4SatsActiveOrder | null;
  orders: Sms4SatsActiveOrder[];
  isCreatingOrder: boolean;
  hasPendingCheckout: boolean;
  isDispatchingPayment: boolean;
  waitingData: Sms4SatsWaitingData;
  failureMessage: string;
  paymentError: string;
  storageRecoveryRequired: boolean;
  unreadableOrderIds: string[];
  isCancellingOrder: boolean;
  nowMs: number;
}
