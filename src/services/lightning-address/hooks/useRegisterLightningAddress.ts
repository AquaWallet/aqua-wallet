import { useEffect } from 'react';
import { featureFlagsService } from '../../settings/FeatureFlagsService';
import { lnAddressRegistrationService } from '../LnAddressRegistrationService';

export const useRegisterLightningAddress = (walletId: string | undefined) => {
  useEffect(() => {
    if (!walletId) return;

    const tryRegister = () => {
      if (!featureFlagsService.isRemoteSetupFetched()) return;
      void lnAddressRegistrationService.maybeRegister(walletId);
    };

    tryRegister();
    return featureFlagsService.subscribeRemoteSetup(tryRegister);
  }, [walletId]);
};
