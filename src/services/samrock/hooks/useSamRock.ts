import { useCallback } from 'react';
import { samRockService } from '../SamRockService';
import type { SamRockRequest } from '../samRockLink';
import type { SamRockOutcome } from '../samRockSubmit';

export const useSamRock = () => {
  const completeSetup = useCallback(
    async (request: SamRockRequest, walletId: string): Promise<SamRockOutcome> => {
      return samRockService.completeSetup(request, walletId);
    },
    [],
  );

  const isConnectedTo = useCallback((walletId: string): boolean => {
    return samRockService.isConnectedTo(walletId);
  }, []);

  const markCreatedForSamRock = useCallback(async (walletId: string): Promise<void> => {
    return samRockService.markCreatedForSamRock(walletId);
  }, []);

  return {
    completeSetup,
    isConnectedTo,
    markCreatedForSamRock,
  };
};
