import { useMemo } from 'react';
import { featureFlagsService } from '../../settings/FeatureFlagsService';
import { isAuthenticated } from '../../account/types';
import { useAccount } from '../../account/useAccount';
import { useApp } from '../../useApp';

export interface LightningAddressState {
  address: string;
  isToggled: boolean;
  giftOpened: boolean;
  isActive: boolean;
  shouldPromptGiftOpen: boolean;
}

export function useLightningAddress(): LightningAddressState | null {
  const { currentWallet } = useApp();
  const walletId = currentWallet?.id ?? '';
  const { authState } = useAccount();

  return useMemo(() => {
    if (!walletId || !featureFlagsService.isLnAddressEnabled()) {
      return null;
    }

    if (!isAuthenticated(authState)) {
      return null;
    }

    const profile = authState.profile;
    const isBoundToOtherWallet = profile.fingerprint != null && profile.fingerprint !== walletId;
    if (isBoundToOtherWallet) {
      return null;
    }

    if (!profile.ln_username) {
      return null;
    }

    const isToggled = profile.ln_address_toggled === true;
    // Treat missing field as true so persisted profiles without it stay active
    const giftOpened = profile.ln_address_gift_opened !== false;

    return {
      address: profile.ln_username,
      isToggled,
      giftOpened,
      isActive: isToggled && giftOpened,
      shouldPromptGiftOpen: isToggled && !giftOpened,
    };
  }, [walletId, authState]);
}
