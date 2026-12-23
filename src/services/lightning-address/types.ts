export interface ILnAddressRegistration {
  maybeRegister(walletId: string): Promise<void>;
  activate(walletId: string): Promise<void>;
}

export interface RegisterAddressesRequest {
  fingerprint: string;
  addresses: string[];
}

export interface IsLnUsernameAvailableResponse {
  isAvailable: boolean;
}

export type UnavailabilityReason = 'taken' | 'brand' | 'format';

export const BRAND_WORDS = ['jan3', 'aqua', 'admin', 'support'] as const;

export const LN_USERNAME_UPDATE_PRODUCT_TYPE = 'LN_USERNAME_UPDATE';

export const AQUA_NET_DOMAIN = '@aqua.net';

export const LN_USERNAME_MAX_LENGTH = 32;

export interface LiquidWalletProduct {
  productType: string;
  lbtcSatsPrice: number;
  usdtBaseUnitsPrice: number;
  usdtDisplayPrice: string;
}

/** Wire values the JAN3 payments API expects — not the display tickers (L-USDT shows as 'USDT'). */
export type PaymentAssetTicker = 'L-BTC' | 'USDt';

export interface CreatePaymentRequestBody {
  asset: PaymentAssetTicker;
  ln_username: string;
}

export interface LnPaymentRequest {
  paymentId: string;
  status: string;
  productType: string;
  assetTicker: PaymentAssetTicker;
  amountFormatted: string;
  /** Decimal string ("0.00003000"); pay `amountBaseUnits`. */
  amount: string;
  amountBaseUnits: number;
  address: string;
  expiresAt: string;
}

export interface SubmitRawTxRequest {
  payment_id: string;
  raw_tx: string;
}
