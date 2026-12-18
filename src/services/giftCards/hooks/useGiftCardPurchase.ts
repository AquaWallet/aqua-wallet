import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { logger } from '../../../utils/logger';
import { useApp } from '../../useApp';
import { useWalletSettings } from '../../settings/hooks/useWalletSettings';
import { Asset, AssetId } from '../../wallet/types';
import { giftCardService } from '../GiftCardService';
import { formatGiftCardRange } from '../giftCardAmounts';
import { EMPTY_GIFT_CARD_CONTACT, isGiftCardContactComplete } from '../giftCardContact';
import {
  giftCardPaymentMethods,
  GiftCardInvoiceAlreadyPaidError,
  GiftCardInvoiceExpiredError,
} from '../payment';
import {
  GiftCardPaymentMethodId,
  type GiftCardPaymentOption,
  type GiftCardPaymentResult,
} from '../payment/types';
import type {
  GiftCardContact,
  GiftCardOrder,
  GiftCardProduct,
  GiftCardProviderId,
  GiftCardPurchaseIntent,
  GiftCardQuote,
} from '../types';
import { useGiftCardDetails } from './useGiftCardDetails';
import { useGiftCardFavoriteToggle } from './useGiftCardFavoriteToggle';
import { useGiftCardPaymentFee, type GiftCardPaymentFee } from './useGiftCardPaymentFee';

const LOG_TAG = 'useGiftCardPurchase';

const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

export enum GiftCardPurchaseStep {
  Details = 'details',
  Amount = 'amount',
  Contact = 'contact',
  Payment = 'payment',
  Confirm = 'confirm',
}

const PURCHASE_STEPS: GiftCardPurchaseStep[] = [
  GiftCardPurchaseStep.Details,
  GiftCardPurchaseStep.Amount,
  GiftCardPurchaseStep.Contact,
  GiftCardPurchaseStep.Payment,
  GiftCardPurchaseStep.Confirm,
];

const STEPS_WITHOUT_CONTACT = PURCHASE_STEPS.filter(step => step !== GiftCardPurchaseStep.Contact);

/**
 * Reaching Confirm prices the purchase and reserves the order in one go; the
 * quote is shown as soon as it lands while the order is still being created.
 * `paid` is terminal: the screen stays mounted under the success screen, and
 * going back to it must never offer the same order again.
 */
export type GiftCardCheckoutState =
  | { status: 'idle' }
  | { status: 'quoting' }
  | { status: 'creatingOrder'; quote: GiftCardQuote }
  | { status: 'ready'; quote: GiftCardQuote; order: GiftCardOrder }
  | { status: 'paid'; quote: GiftCardQuote; order: GiftCardOrder }
  | { status: 'error'; error: unknown };

export interface GiftCardPurchaseController {
  step: GiftCardPurchaseStep;
  stepIndex: number;
  steps: GiftCardPurchaseStep[];
  isFirstStep: boolean;
  storesOrdersOnDevice: boolean;
  intent: GiftCardPurchaseIntent | null;
  product: GiftCardProduct | null;
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
  priceRange: string;
  region?: string;
  isSaved: boolean;
  toggleFavorite: () => Promise<void>;
  amount: number | null;
  setAmount: (amount: number | null) => void;
  /** On a card with both listed and free amounts, whether the free-amount numpad is showing. */
  isEnteringOtherAmount: boolean;
  /** Switches between the listed values and the numpad; clears the amount picked so far. */
  setEnteringOtherAmount: (entering: boolean) => void;
  contact: GiftCardContact;
  setContactField: (field: keyof GiftCardContact, value: string) => void;
  paymentAsset: Asset | null;
  /** Picks a Payment-step tile by the asset it reports; see optionForAsset. */
  selectPaymentAsset: (asset: Asset | null) => void;
  payableAssetIds: AssetId[];
  checkout: GiftCardCheckoutState;
  retryCheckout: () => void;
  onBuy: () => void;
  onSendAsGift?: () => void;
  goToPreviousStep: () => void;
  confirmAmount: () => void;
  confirmContact: () => void;
  fee: GiftCardPaymentFee;
  isPaying: boolean;
  payError: unknown;
  /** Pays the order with its method; resolves to the payment, or null if nothing was paid. */
  confirmPay: () => Promise<GiftCardPaymentResult | null>;
}

/**
 * The Payment page currently lists every option in one asset selector, which reports only the
 * tapped asset, so it can't yet tell apart two methods offering the same asset: the first wins.
 */
function optionForAsset(
  options: GiftCardPaymentOption[],
  asset: Asset | null,
): GiftCardPaymentOption | null {
  return options.find(option => option.assetId === asset?.id) ?? null;
}

export function useGiftCardPurchase(
  provider: GiftCardProviderId,
  cardId: string,
): GiftCardPurchaseController {
  const [step, setStep] = useState(GiftCardPurchaseStep.Details);
  const [intent, setIntent] = useState<GiftCardPurchaseIntent | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  const [isEnteringOtherAmount, setIsEnteringOtherAmount] = useState(false);
  const [paymentAsset, setPaymentAsset] = useState<Asset | null>(null);
  const [contact, setContact] = useState<GiftCardContact>(EMPTY_GIFT_CARD_CONTACT);
  const [checkout, setCheckout] = useState<GiftCardCheckoutState>({ status: 'idle' });
  const [isPaying, setIsPaying] = useState(false);
  const [payError, setPayError] = useState<unknown>(null);
  // Each checkout attempt gets a run number; only the latest may write its result.
  const checkoutRunRef = useRef(0);
  const payingRef = useRef(false);

  const { currentWallet } = useApp();
  const walletId = currentWallet?.id ?? '';
  const { region, referenceCurrency } = useWalletSettings(walletId);
  const { product, isLoading, error, retry } = useGiftCardDetails(
    provider,
    cardId,
    referenceCurrency,
  );
  const { isSaved, toggle } = useGiftCardFavoriteToggle(provider, cardId);

  const collectsContact = giftCardService.collectsContact(provider);
  const deviceOrders = giftCardService.deviceOrders(provider);
  const steps = collectsContact ? PURCHASE_STEPS : STEPS_WITHOUT_CONTACT;

  const priceRange = product ? formatGiftCardRange(product) : '';
  const stepIndex = Math.max(0, steps.indexOf(step));
  const order = checkout.status === 'ready' ? checkout.order : null;
  const quote = checkout.status === 'ready' ? checkout.quote : null;
  // Stable per provider: the options feed the callbacks below, the asset ids the Payment page.
  const { paymentOptions, payableAssetIds } = useMemo(() => {
    const options = giftCardService
      .paymentMethodIds(provider)
      .flatMap(methodId =>
        giftCardPaymentMethods[methodId].assetIds.map(assetId => ({ methodId, assetId })),
      );
    return { paymentOptions: options, payableAssetIds: options.map(option => option.assetId) };
  }, [provider]);
  const paymentOption = optionForAsset(paymentOptions, paymentAsset);

  // What a checkout is prepared for. Re-entering Confirm with the same inputs must reuse the
  // reserved order, not ask the provider for another one; another method needs its own order.
  const checkoutInputsFor = useCallback(
    (methodId: GiftCardPaymentMethodId): string | null =>
      product
        ? [walletId, provider, product.id, amount, JSON.stringify(contact), methodId].join('|')
        : null,
    [walletId, provider, product, amount, contact],
  );
  const preparedInputsRef = useRef<string | null>(null);

  const startPurchase = useCallback((nextIntent: GiftCardPurchaseIntent) => {
    checkoutRunRef.current += 1;
    preparedInputsRef.current = null;
    setIntent(nextIntent);
    setAmount(null);
    setIsEnteringOtherAmount(false);
    setPaymentAsset(null);
    setContact(EMPTY_GIFT_CARD_CONTACT);
    setCheckout({ status: 'idle' });
    setPayError(null);
    setStep(GiftCardPurchaseStep.Amount);
  }, []);

  const setEnteringOtherAmount = useCallback((entering: boolean) => {
    setAmount(null);
    setIsEnteringOtherAmount(entering);
  }, []);

  const onBuy = useCallback(() => startPurchase('buy'), [startPurchase]);
  const onSendAsGift = useCallback(() => startPurchase('gift'), [startPurchase]);

  const setContactField = useCallback((field: keyof GiftCardContact, value: string) => {
    setContact(prev => ({ ...prev, [field]: value }));
  }, []);

  const goToPreviousStep = useCallback(() => {
    setStep(current => {
      const index = steps.indexOf(current);
      return index <= 0 ? current : steps[index - 1];
    });
  }, [steps]);

  const confirmAmount = useCallback(() => {
    if (amount == null || !product || !intent) {
      return;
    }
    setPaymentAsset(null);
    setStep(steps[steps.indexOf(GiftCardPurchaseStep.Amount) + 1]);
  }, [amount, product, intent, steps]);

  const confirmContact = useCallback(() => {
    if (!intent || !isGiftCardContactComplete(intent, contact)) {
      return;
    }
    setStep(GiftCardPurchaseStep.Payment);
  }, [intent, contact]);

  const prepareCheckout = useCallback(
    async (methodId: GiftCardPaymentMethodId) => {
      const inputs = checkoutInputsFor(methodId);
      if (!product || amount == null || !walletId || !inputs) {
        return;
      }
      const run = ++checkoutRunRef.current;
      const isCurrent = () => run === checkoutRunRef.current;
      preparedInputsRef.current = inputs;
      setCheckout({ status: 'quoting' });
      // A failed payment belongs to the order it was for, not to the one replacing it.
      setPayError(null);
      try {
        const { quote, order: createdOrder } = await giftCardService.prepareCheckout(
          provider,
          walletId,
          product,
          amount,
          contact,
          methodId,
          quote => {
            if (isCurrent()) setCheckout({ status: 'creatingOrder', quote });
          },
        );
        if (isCurrent()) setCheckout({ status: 'ready', quote, order: createdOrder });
      } catch (e) {
        logger.error(LOG_TAG, 'Failed to prepare gift card checkout', e);
        if (isCurrent()) setCheckout({ status: 'error', error: e });
      }
    },
    [provider, walletId, product, amount, contact, checkoutInputsFor],
  );

  const selectPaymentAsset = useCallback(
    (asset: Asset | null) => {
      setPaymentAsset(asset);
      const option = optionForAsset(paymentOptions, asset);
      if (!option) {
        return;
      }
      setStep(GiftCardPurchaseStep.Confirm);
      const alreadyPrepared =
        preparedInputsRef.current === checkoutInputsFor(option.methodId) &&
        checkout.status !== 'idle' &&
        checkout.status !== 'error';
      if (!alreadyPrepared) {
        void prepareCheckout(option.methodId);
      }
    },
    [paymentOptions, checkoutInputsFor, checkout.status, prepareCheckout],
  );

  const retryCheckout = useCallback(() => {
    if (paymentOption) {
      void prepareCheckout(paymentOption.methodId);
    }
  }, [paymentOption, prepareCheckout]);

  const abandonOrder = useCallback((error: unknown) => {
    checkoutRunRef.current += 1;
    preparedInputsRef.current = null;
    setCheckout({ status: 'error', error });
  }, []);

  // A lapsed payment request can't be revived; once it expires, "Try again" reserves a fresh order.
  const paymentExpiresAt = order?.payment.expiresAt;
  useEffect(() => {
    if (paymentExpiresAt == null || isPaying) {
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    // setTimeout overflows past MAX_TIMER_DELAY_MS and would fire at once, so far expiries wait in steps.
    const waitForExpiry = () => {
      const remaining = paymentExpiresAt - Date.now();
      if (remaining <= 0) {
        abandonOrder(new GiftCardInvoiceExpiredError());
        return;
      }
      timer = setTimeout(waitForExpiry, Math.min(remaining, MAX_TIMER_DELAY_MS));
    };
    waitForExpiry();
    return () => clearTimeout(timer);
  }, [paymentExpiresAt, isPaying, abandonOrder]);

  const fee = useGiftCardPaymentFee({
    methodId: paymentOption?.methodId ?? null,
    payment: order?.payment ?? null,
    assetId: paymentAsset?.id ?? null,
  });

  const confirmPay = useCallback(async (): Promise<GiftCardPaymentResult | null> => {
    // A ref, not `isPaying`: a second call in the same frame must not see stale state.
    if (
      payingRef.current ||
      !order ||
      !quote ||
      !product ||
      amount == null ||
      !paymentAsset ||
      !fee.canPay
    ) {
      return null;
    }
    payingRef.current = true;
    setPayError(null);
    setIsPaying(true);
    try {
      await deviceOrders?.record(walletId, { product, amount, quote, order });
      const result = await giftCardPaymentMethods[order.payment.method].pay(
        order.payment,
        paymentAsset.id,
        {
          feeRate:
            fee.kind === 'onChain' ? fee.sendFee.selectedFee?.feeRate ?? undefined : undefined,
          approvedLnFees: fee.kind === 'lightning' ? fee.approvedFees ?? undefined : undefined,
        },
      );
      // A failure here only delays the order showing as paid; the next sync recovers it.
      deviceOrders
        ?.markPaid(walletId, order.uuid)
        .catch(e => logger.error(LOG_TAG, 'Failed to record gift card payment', e));
      checkoutRunRef.current += 1;
      setCheckout(current =>
        current.status === 'ready' && current.order === order
          ? { status: 'paid', quote: current.quote, order }
          : current,
      );
      return result;
    } catch (e) {
      logger.error(LOG_TAG, 'Failed to pay gift card order', e);
      if (
        e instanceof GiftCardInvoiceExpiredError ||
        e instanceof GiftCardInvoiceAlreadyPaidError
      ) {
        abandonOrder(e);
      } else {
        setPayError(e);
        if (fee.kind === 'lightning') {
          // A retry must be approved on live fees, not stale ones.
          void fee.refreshFees();
        }
      }
      return null;
    } finally {
      payingRef.current = false;
      setIsPaying(false);
    }
  }, [order, quote, product, amount, paymentAsset, fee, abandonOrder, deviceOrders, walletId]);

  return {
    step,
    stepIndex,
    steps,
    isFirstStep: step === GiftCardPurchaseStep.Details,
    storesOrdersOnDevice: deviceOrders !== undefined,
    intent,
    product,
    isLoading,
    error,
    retry,
    priceRange,
    region,
    isSaved,
    toggleFavorite: toggle,
    amount,
    setAmount,
    isEnteringOtherAmount,
    setEnteringOtherAmount,
    contact,
    setContactField,
    paymentAsset,
    selectPaymentAsset,
    payableAssetIds,
    checkout,
    retryCheckout,
    onBuy,
    onSendAsGift: collectsContact ? onSendAsGift : undefined,
    goToPreviousStep,
    confirmAmount,
    confirmContact,
    fee,
    isPaying,
    payError,
    confirmPay,
  };
}
