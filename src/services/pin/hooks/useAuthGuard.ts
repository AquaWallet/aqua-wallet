import { useCallback } from 'react';
import { usePinAuth } from './usePinAuth';
import { useAppNavigation, Routes } from '../../../navigation';

export function useAuthGuard() {
  const navigation = useAppNavigation();
  const { isPinEnabled } = usePinAuth();

  const withAuth = useCallback(
    async (onAuthenticated: () => void) => {
      if (!isPinEnabled) {
        onAuthenticated();
        return;
      }

      navigation.navigate(Routes.CHECK_PIN, {
        mode: 'verify',
        canCancel: true,
        onSuccess: () => {
          navigation.goBack();
          onAuthenticated();
        },
      });
    },
    [isPinEnabled, navigation],
  );

  return { withAuth };
}
