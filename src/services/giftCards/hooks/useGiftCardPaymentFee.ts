import { useTranslation } from 'react-i18next';
import { useSendFee, type UseSendFeeResult } from '../../fee/hooks/useSendFee';
import type { LnSwapFeeInfo } from '../../swap/lightning/LnSwapTypes';
import { useLnSendFee } from '../../swap/hooks/useLnSendFee';
import { useUtils } from '../../utils/useUtils';
import { useAmountValidation } from '../../validation/useAmountValidation';
import { useSpendableBalance } from '../../wallet/hooks/useWallet';
import { Asset, AssetId } from '../../wallet/types';
import { GiftCardPaymentMethodId, type GiftCardPaymentTarget } from '../payment/types';

/**
 * The fee the selected method charges, and whether the order can be paid with it. Follows the
 * selected method, so the right fee section shows while the order is still being created.
 */
export type GiftCardPaymentFee =
  | { kind: 'none'; canPay: false }
  | { kind: 'onChain'; sendFee: UseSendFeeResult; canPay: boolean }
  | {
      kind: 'lightning';
      /** `null` until the order (and so its invoice amount) and the provider's fees exist. */
      swapFee: GiftCardLightningFee | null;
      /** The fees `swapFee` shows; the payment passes them on to bound the lockup. */
      approvedFees: LnSwapFeeInfo | null;
      problem: string | null;
      feesUnavailable: boolean;
      refreshFees: () => Promise<void>;
      canPay: boolean;
    };

export interface GiftCardLightningFee {
  /** Undefined until the lockup transaction's fee is estimated. */
  totalFee: number | undefined;
  percentageFee: number;
}

const BTC_ASSET = Asset.fromId(AssetId.BTC);
const LBTC_ASSET = Asset.fromId(AssetId.LBTC);
const LIGHTNING_ASSET = Asset.fromId(AssetId.LIGHTNING);

interface UseGiftCardPaymentFeeArgs {
  methodId: GiftCardPaymentMethodId | null;
  payment: GiftCardPaymentTarget | null;
  assetId: AssetId | null;
}

/**
 * Both methods' hooks always run (rules of hooks); each fetches and validates only while its
 * method is the selected one.
 */
export function useGiftCardPaymentFee({
  methodId,
  payment,
  assetId,
}: UseGiftCardPaymentFeeArgs): GiftCardPaymentFee {
  const { t } = useTranslation();
  const { displayUnit, currency } = useUtils();
  const onChain = payment?.method === GiftCardPaymentMethodId.ON_CHAIN ? payment : null;
  const lightning = payment?.method === GiftCardPaymentMethodId.LIGHTNING ? payment : null;

  const sendFee = useSendFee({
    asset: assetId ? Asset.fromId(assetId) : BTC_ASSET,
    address: onChain?.address ?? '',
    amount: onChain?.amount ?? 0,
    sendAll: false,
    enabled: !!onChain && !!assetId,
    // The order's payment request expires, and it is unconfirmed whether a payment that confirms
    // after that still delivers the card, so a custom rate can't go below Standard here.
    customFeeFloor: 'standard',
  });

  const {
    sendFee: lnFee,
    isLive,
    isLoading,
    refresh,
    validateLightningSendAmount,
  } = useLnSendFee(lightning?.amount, methodId === GiftCardPaymentMethodId.LIGHTNING);
  const spendableLbtc = useSpendableBalance(LBTC_ASSET);
  // The lockup fee joins the check once estimated; until then the lockup alone is checked.
  const balanceCheck = useAmountValidation({
    amount: lnFee ? lnFee.lockupAmount + (lnFee.lockupTxFee ?? 0) : 0,
    balance: spendableLbtc,
    target: { kind: 'crypto', asset: LIGHTNING_ASSET, displayUnit, currency },
  });

  switch (methodId) {
    case GiftCardPaymentMethodId.ON_CHAIN:
      return { kind: 'onChain', sendFee, canPay: !!onChain && sendFee.canSend };
    case GiftCardPaymentMethodId.LIGHTNING: {
      const feesUnavailable = !isLoading && !isLive;
      const lightningFee = {
        kind: 'lightning',
        swapFee: null,
        approvedFees: null,
        problem: null,
        feesUnavailable,
        refreshFees: refresh,
        canPay: false,
      } as const;
      if (!lightning) {
        return lightningFee;
      }
      if (!lnFee) {
        return { ...lightningFee, problem: feesUnavailable ? t('feeEstimationFailed') : null };
      }
      const limitCheck = validateLightningSendAmount(lightning.amount, LIGHTNING_ASSET);
      return {
        ...lightningFee,
        swapFee: {
          totalFee: lnFee.totalFee,
          percentageFee: lnFee.approvedFees.percentageFee,
        },
        approvedFees: lnFee.approvedFees,
        problem: limitCheck.error ?? balanceCheck.error,
        canPay: limitCheck.isValid && balanceCheck.isValid,
      };
    }
    default:
      return { kind: 'none', canPay: false };
  }
}
