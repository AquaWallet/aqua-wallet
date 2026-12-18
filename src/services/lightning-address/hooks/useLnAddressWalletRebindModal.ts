import { useCallback, useEffect, useRef, useState } from 'react';
import { useAccount } from '../../account/useAccount';
import { logger } from '../../../utils/logger';

const LOG_TAG = 'LnAddressWalletRebindModal';

export interface UseLnAddressWalletRebindModalOptions {
  onUnauthenticated?: () => void;
  onActivateError?: (error: unknown) => void;
}

export interface UseLnAddressWalletRebindModalResult {
  visible: boolean;
  isDismissible: boolean;
  isActivating: boolean;
  onPrimaryPress: () => void;
  onSecondaryPress: () => void;
  onClose: () => void;
}

export function useLnAddressWalletRebindModal(
  options: UseLnAddressWalletRebindModalOptions = {},
): UseLnAddressWalletRebindModalResult {
  const { onUnauthenticated, onActivateError } = options;
  const { authState, isLoading, error, activateLnAddress, signOut } = useAccount();

  const [visible, setVisible] = useState(false);
  const [isActivating, setIsActivating] = useState(false);
  const actionTaken = useRef(false);
  const lastHandledStatus = useRef<string | null>(null);

  useEffect(() => {
    if (authState.status === 'authenticated') {
      setVisible(false);
    }
  }, [authState.status]);

  useEffect(() => {
    if (authState.status === lastHandledStatus.current) {
      return;
    }
    lastHandledStatus.current = authState.status;

    if (authState.status === 'pendingWalletRebind') {
      actionTaken.current = false;
      setVisible(true);
    } else if (authState.status === 'unauthenticated') {
      setVisible(false);
      onUnauthenticated?.();
    }
  }, [authState.status, onUnauthenticated]);

  useEffect(() => {
    if (error && visible) {
      setVisible(false);
    }
  }, [error, visible]);

  const onPrimaryPress = useCallback(() => {
    if (authState.status !== 'pendingWalletRebind' || actionTaken.current) {
      return;
    }
    actionTaken.current = true;
    setIsActivating(true);
    activateLnAddress()
      .catch(err => {
        logger.error(LOG_TAG, 'Failed to activate lightning address', err);
        actionTaken.current = false;
        onActivateError?.(err);
      })
      .finally(() => setIsActivating(false));
  }, [authState.status, activateLnAddress, onActivateError]);

  const onSecondaryPress = useCallback(() => {
    actionTaken.current = true;
    setVisible(false);
    signOut().catch(err => logger.error(LOG_TAG, 'Failed to sign out after rebind cancel', err));
  }, [signOut]);

  const onClose = useCallback(() => {
    setVisible(false);
    if (!actionTaken.current) {
      signOut().catch(err => logger.error(LOG_TAG, 'Failed to sign out after rebind dismiss', err));
    }
  }, [signOut]);

  return {
    visible,
    isDismissible: !isLoading,
    isActivating,
    onPrimaryPress,
    onSecondaryPress,
    onClose,
  };
}
