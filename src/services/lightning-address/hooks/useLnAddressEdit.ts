import { useState, useCallback, useRef, useEffect } from 'react';
import { AQUA_NET_DOMAIN, LN_USERNAME_MAX_LENGTH, BRAND_WORDS } from '../types';
import { lnAddressEditService } from '../LnAddressEditService';
import type { LiquidWalletProduct, LnPaymentRequest, UnavailabilityReason } from '../types';
import type { Asset } from '../../wallet/types';
import { logger } from '../../../utils/logger';
import { useApp } from '../../useApp';

const LOG_TAG = 'useLnAddressEdit';
const AVAILABILITY_DEBOUNCE_MS = 500;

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
  const availabilityDebounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [step, setStep] = useState<LnAddressEditStep>('pay');
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [product, setProduct] = useState<LiquidWalletProduct | null>(null);
  const [paymentRequest, setPaymentRequest] = useState<LnPaymentRequest | null>(null);
  const [isLoadingProduct, setIsLoadingProduct] = useState(false);
  const [isLoadingPaymentRequest, setIsLoadingPaymentRequest] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<Error | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState(false);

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
        if (availabilityDebounceTimer.current) {
          clearTimeout(availabilityDebounceTimer.current);
          availabilityDebounceTimer.current = null;
        }
        setUnavailabilityReason(null);
        setIsCheckingAvailability(false);
        return;
      }

      if (availabilityDebounceTimer.current) {
        clearTimeout(availabilityDebounceTimer.current);
      }

      const validationResult = validateUsername(trimmed);
      if (validationResult !== null) {
        setUnavailabilityReason(validationResult);
        setIsCheckingAvailability(false);
        return;
      }

      setUnavailabilityReason(null);
      setIsCheckingAvailability(true);
      availabilityDebounceTimer.current = setTimeout(() => {
        availabilityDebounceTimer.current = null;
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
    [localUsername, walletId],
  );

  const selectAsset = useCallback(
    (asset: Asset) => {
      setSelectedAsset(asset);
      setStep('confirm');
      setIsLoadingPaymentRequest(true);
      lnAddressEditService
        .createPaymentRequest(walletId, asset, inputUsername.trim())
        .then(setPaymentRequest)
        .catch(err => logger.error(LOG_TAG, 'Failed to create payment request', err))
        .finally(() => setIsLoadingPaymentRequest(false));
    },
    [walletId, inputUsername],
  );

  const submit = useCallback(async () => {
    if (!paymentRequest || !selectedAsset) {
      logger.warn(LOG_TAG, 'submit called without paymentRequest or selectedAsset');
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      await lnAddressEditService.submitPayment(walletId, paymentRequest, selectedAsset);
      setSubmitSuccess(true);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      logger.error(LOG_TAG, 'Payment submission failed', error);
      setSubmitError(error);
    } finally {
      setIsSubmitting(false);
    }
  }, [paymentRequest, selectedAsset, walletId]);

  const reset = useCallback(() => {
    setInputUsernameState(localUsername);
    setIsAvailable(null);
    setUnavailabilityReason(null);
    setAvailabilityCheckFailed(false);
    setIsCheckingAvailability(false);
    setStep('pay');
    setSelectedAsset(null);
    setPaymentRequest(null);
    setIsSubmitting(false);
    setSubmitError(null);
    setSubmitSuccess(false);
    availabilityRequestId.current += 1;
    if (availabilityDebounceTimer.current) {
      clearTimeout(availabilityDebounceTimer.current);
      availabilityDebounceTimer.current = null;
    }
  }, [localUsername]);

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
