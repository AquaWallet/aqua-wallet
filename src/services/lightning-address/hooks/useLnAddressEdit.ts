import { useState, useCallback, useRef, useEffect } from 'react';
import { AQUA_NET_DOMAIN, LN_USERNAME_MAX_LENGTH, BRAND_WORDS } from '../types';
import { lnAddressEditService } from '../LnAddressEditService';
import type { LiquidWalletProduct, LnPaymentRequest, UnavailabilityReason } from '../types';
import { Asset, AssetId } from '../../wallet/types';
import { useSendFee, type UseSendFeeResult } from '../../fee/hooks/useSendFee';
import { logger } from '../../../utils/logger';
import { useApp } from '../../useApp';
import { useDebouncedTimer } from '../../../hooks/useDebouncedTimer';

const LOG_TAG = 'useLnAddressEdit';
const AVAILABILITY_DEBOUNCE_MS = 500;
const LBTC_ASSET = Asset.fromId(AssetId.LBTC);

export type LnAddressEditStep = 'pay' | 'confirm';

function validateUsername(username: string): UnavailabilityReason | null {
  if (
    username.length < 4 ||
    username.length > 32 ||
    !/^[a-z0-9.]+$/.test(username) ||
    username.startsWith('.') ||
    username.endsWith('.') ||
    (username.match(/\./g) ?? []).length > 1
  ) {
    return 'format';
  }
  if (BRAND_WORDS.some(word => username.includes(word))) {
    return 'brand';
  }
  return null;
}

export interface UseLnAddressEditResult {
  inputUsername: string;
  isAvailable: boolean | null;
  isCheckingAvailability: boolean;
  newAddress: string;
  isNextEnabled: boolean;
  unavailabilityReason: UnavailabilityReason | null;
  availabilityCheckFailed: boolean;
  step: LnAddressEditStep;
  selectedAsset: Asset | null;
  product: LiquidWalletProduct | null;
  paymentRequest: LnPaymentRequest | null;
  fee: UseSendFeeResult;
  isLoadingProduct: boolean;
  isLoadingPaymentRequest: boolean;
  isSubmitting: boolean;
  submitError: Error | null;
  submitSuccess: boolean;
  setUsername: (value: string) => void;
  selectAsset: (asset: Asset) => void;
  submit: () => Promise<void>;
  reset: () => void;
}

export function useLnAddressEdit(currentUsername: string): UseLnAddressEditResult {
  const { currentWallet } = useApp();
  const walletId = currentWallet?.id ?? '';
  const localUsername = currentUsername.split('@')[0];

  const [inputUsername, setInputUsernameState] = useState(localUsername);
  const [isAvailable, setIsAvailable] = useState<boolean | null>(null);
  const [unavailabilityReason, setUnavailabilityReason] = useState<UnavailabilityReason | null>(
    null,
  );
  const [availabilityCheckFailed, setAvailabilityCheckFailed] = useState(false);
  const [isCheckingAvailability, setIsCheckingAvailability] = useState(false);
  const availabilityRequestId = useRef(0);
  const availabilityTimer = useDebouncedTimer();

  const [step, setStep] = useState<LnAddressEditStep>('pay');
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [product, setProduct] = useState<LiquidWalletProduct | null>(null);
  const [paymentRequest, setPaymentRequest] = useState<LnPaymentRequest | null>(null);
  const [isLoadingProduct, setIsLoadingProduct] = useState(false);
  const [isLoadingPaymentRequest, setIsLoadingPaymentRequest] = useState(false);
  const paymentRequestId = useRef(0);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<Error | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  // State flips only on the next render; a second confirm before it would pay twice.
  const submittingRef = useRef(false);

  const fee = useSendFee({
    asset: selectedAsset ?? LBTC_ASSET,
    address: paymentRequest?.address ?? '',
    amount: paymentRequest?.amountBaseUnits ?? 0,
    sendAll: false,
    enabled: paymentRequest != null && selectedAsset != null,
  });
  const { selectedFee, canSend } = fee;

  useEffect(() => {
    if (!walletId) return;
    setIsLoadingProduct(true);
    lnAddressEditService
      .getUsernameUpdateProduct(walletId)
      .then(setProduct)
      .catch(err => logger.error(LOG_TAG, 'Failed to fetch product', err))
      .finally(() => setIsLoadingProduct(false));
  }, [walletId]);

  const setUsername = useCallback(
    (value: string) => {
      const sanitized = value.replace(/@/g, '').toLowerCase().slice(0, LN_USERNAME_MAX_LENGTH);
      setInputUsernameState(sanitized);
      setIsAvailable(null);
      setAvailabilityCheckFailed(false);

      const trimmed = sanitized.trim();
      if (!trimmed || trimmed === localUsername) {
        availabilityRequestId.current += 1;
        availabilityTimer.cancel();
        setUnavailabilityReason(null);
        setIsCheckingAvailability(false);
        return;
      }

      availabilityTimer.cancel();

      const validationResult = validateUsername(trimmed);
      if (validationResult !== null) {
        setUnavailabilityReason(validationResult);
        setIsCheckingAvailability(false);
        return;
      }

      setUnavailabilityReason(null);
      setIsCheckingAvailability(true);
      availabilityTimer.schedule(() => {
        const requestId = ++availabilityRequestId.current;
        void (async () => {
          try {
            const result = await lnAddressEditService.isUsernameAvailable(walletId, trimmed);
            if (requestId !== availabilityRequestId.current) {
              return;
            }
            setIsAvailable(result.isAvailable);
            setUnavailabilityReason(result.isAvailable ? null : 'taken');
            setAvailabilityCheckFailed(false);
          } catch (err) {
            if (requestId !== availabilityRequestId.current) {
              return;
            }
            logger.error(LOG_TAG, 'Availability check failed', err);
            setIsAvailable(null);
            setUnavailabilityReason(null);
            setAvailabilityCheckFailed(true);
          } finally {
            if (requestId === availabilityRequestId.current) {
              setIsCheckingAvailability(false);
            }
          }
        })();
      }, AVAILABILITY_DEBOUNCE_MS);
    },
    [localUsername, walletId, availabilityTimer],
  );

  const selectAsset = useCallback(
    (asset: Asset) => {
      const requestId = ++paymentRequestId.current;
      setSelectedAsset(asset);
      setPaymentRequest(null);
      setStep('confirm');
      setIsLoadingPaymentRequest(true);
      lnAddressEditService
        .createPaymentRequest(walletId, asset, inputUsername.trim())
        .then(request => {
          if (requestId === paymentRequestId.current) setPaymentRequest(request);
        })
        .catch(err => logger.error(LOG_TAG, 'Failed to create payment request', err))
        .finally(() => {
          if (requestId === paymentRequestId.current) setIsLoadingPaymentRequest(false);
        });
    },
    [walletId, inputUsername],
  );

  const submit = useCallback(async () => {
    if (submittingRef.current) return;
    if (!paymentRequest || !selectedAsset || !selectedFee || !canSend) {
      logger.warn(LOG_TAG, 'submit called without paymentRequest, selectedAsset or a payable fee');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      await lnAddressEditService.submitPayment(
        walletId,
        paymentRequest,
        selectedAsset,
        selectedFee,
      );
      setSubmitSuccess(true);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      logger.error(LOG_TAG, 'Payment submission failed', error);
      setSubmitError(error);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }, [paymentRequest, selectedAsset, selectedFee, canSend, walletId]);

  const reset = useCallback(() => {
    setInputUsernameState(localUsername);
    setIsAvailable(null);
    setUnavailabilityReason(null);
    setAvailabilityCheckFailed(false);
    setIsCheckingAvailability(false);
    setStep('pay');
    setSelectedAsset(null);
    setPaymentRequest(null);
    setIsLoadingPaymentRequest(false);
    paymentRequestId.current += 1;
    setIsSubmitting(false);
    setSubmitError(null);
    setSubmitSuccess(false);
    availabilityRequestId.current += 1;
    availabilityTimer.cancel();
  }, [localUsername, availabilityTimer]);

  const trimmed = inputUsername.trim();
  const newAddress = trimmed ? `${trimmed}${AQUA_NET_DOMAIN}` : '';
  const isNextEnabled = trimmed.length > 0 && trimmed !== localUsername && isAvailable === true;

  return {
    inputUsername,
    isAvailable,
    isCheckingAvailability,
    newAddress,
    isNextEnabled,
    unavailabilityReason,
    availabilityCheckFailed,
    step,
    selectedAsset,
    product,
    paymentRequest,
    fee,
    isLoadingProduct,
    isLoadingPaymentRequest,
    isSubmitting,
    submitError,
    submitSuccess,
    setUsername,
    selectAsset,
    submit,
    reset,
  };
}
