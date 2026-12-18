import type { LnSwapFeeInfo } from '../../swap/lightning/LnSwapTypes';
import type { AssetId } from '../../wallet/types';

export const GiftCardPaymentMethodId = {
  ON_CHAIN: 'onChain',
  LIGHTNING: 'lightning',
} as const;

export type GiftCardPaymentMethodId =
  (typeof GiftCardPaymentMethodId)[keyof typeof GiftCardPaymentMethodId];

interface PaymentTargetBase {
  amount: number;
  /** Milliseconds since the epoch; past it the order can no longer be paid. */
  expiresAt?: number;
}

export interface OnChainPaymentTarget extends PaymentTargetBase {
  method: typeof GiftCardPaymentMethodId.ON_CHAIN;
  address: string;
}

export interface LightningPaymentTarget extends PaymentTargetBase {
  method: typeof GiftCardPaymentMethodId.LIGHTNING;
  invoice: string;
  expiresAt: number;
}

/** What a provider's order asks to be paid: an address or an invoice, never both. */
export type GiftCardPaymentTarget = OnChainPaymentTarget | LightningPaymentTarget;

/** One Payment-step tile: a method paired with the asset the user picks for it. */
export interface GiftCardPaymentOption {
  methodId: GiftCardPaymentMethodId;
  assetId: AssetId;
}

export interface GiftCardPaymentResult {
  txId: string;
  assetId: AssetId;
  amount: number;
  feeAmount?: number;
  recipient: string;
  /** Lightning only: the success screen waits on this swap before calling the payment sent. */
  swapOrderId?: string;
}

export interface GiftCardPayOptions {
  /** sats/vB chosen in the fee picker; required by methods that broadcast directly. */
  feeRate?: number;
  /** The swap fees shown on confirm; required by Lightning, whose lockup they bound. */
  approvedLnFees?: LnSwapFeeInfo;
}

export interface GiftCardPaymentMethod {
  readonly id: GiftCardPaymentMethodId;
  readonly assetIds: AssetId[];
  pay(
    target: GiftCardPaymentTarget,
    assetId: AssetId,
    options: GiftCardPayOptions,
  ): Promise<GiftCardPaymentResult>;
}
