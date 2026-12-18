import { AppState } from 'react-native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Routes } from '../../navigation/types';
import type { RootStackParamList } from '../../navigation/types';
// NOTE: Direct pinAuthService import is intentional here. Callers route right after the passcode
// service has (re)loaded, inside an effect or a handler; the usePinAuth() hook would still hold the
// state from before that load, because its update arrives with the next render.
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { pinAuthService, isPinRequired } from '../../services/pin';
// Same reason as above: a plain routing function, no hook to go through.
// eslint-disable-next-line @typescript-eslint/no-restricted-imports
import { backupReminderService } from '../../services/backup';
import { logger } from '../../utils/logger';

const LOG_TAG = 'RouteIntoWallet';

interface RouteIntoWalletOptions {
  walletId?: string;
  /** Aligns the current logo with the passcode screen before revealing its content. */
  alignLogoWithPasscode?: () => Promise<void>;
}

/** Opens a wallet that is present: Home, or the passcode in front of Home. */
export async function routeIntoWallet(
  navigation: NativeStackNavigationProp<RootStackParamList>,
  { walletId, alignLogoWithPasscode }: RouteIntoWalletOptions = {},
): Promise<void> {
  const replaceWithHome = () => navigation.replace(Routes.HOME);

  if (!isPinRequired(pinAuthService.getStatus().authState)) {
    await openHome(navigation, walletId, replaceWithHome);
    return;
  }

  const bioState = pinAuthService.getBiometricState();
  if (bioState.isEnabled && bioState.isAvailable) {
    if (AppState.currentState !== 'active') {
      await waitUntilActive();
    }
    if (await pinAuthService.authenticateWithBiometric()) {
      logger.log(LOG_TAG, 'Biometric unlock succeeded, opening Home');
      pinAuthService.recordAuthentication();
      await openHome(navigation, walletId, replaceWithHome);
      return;
    }

    logger.log(LOG_TAG, 'Biometric prompt cancelled/failed, showing PIN screen');
    await alignLogoWithPasscode?.();
    replaceWithPasscode(navigation, walletId, {
      noTransition: true,
      fadeInContent: alignLogoWithPasscode !== undefined,
      allowBiometricUnlock: true,
    });
    return;
  }

  logger.log(LOG_TAG, 'PIN-only, showing PIN screen');
  replaceWithPasscode(navigation, walletId);
}

// Home sits under the reminder so its Later and the backup flow's popToTop both land there.
async function openHome(
  navigation: NativeStackNavigationProp<RootStackParamList>,
  walletId: string | undefined,
  showHome: () => void,
): Promise<void> {
  // No current wallet means none has a seed, so no wallet's settings can be read for it.
  if (walletId === undefined) {
    backupReminderService.endLoad('opened without a current wallet');
  } else if (await backupReminderService.takeLoadDecision(walletId)) {
    logger.log(LOG_TAG, 'Backup reminder due, showing it in front of Home');
    navigation.reset({
      index: 1,
      routes: [{ name: Routes.HOME }, { name: Routes.WALLET_BACKUP, params: { walletId } }],
    });
    return;
  }
  showHome();
}

// A backgrounded Android activity cannot host the prompt, and its rejection reads as a cancel.
function waitUntilActive(): Promise<void> {
  logger.log(LOG_TAG, 'App not active, waiting for the foreground before the biometric prompt');
  return new Promise(resolve => {
    const subscription = AppState.addEventListener('change', nextState => {
      if (nextState !== 'active') return;
      subscription.remove();
      resolve();
    });
  });
}

function replaceWithPasscode(
  navigation: NativeStackNavigationProp<RootStackParamList>,
  walletId: string | undefined,
  transition: Pick<
    NonNullable<RootStackParamList[typeof Routes.CHECK_PIN]>,
    'noTransition' | 'fadeInContent' | 'allowBiometricUnlock'
  > = {},
): void {
  // The passcode stays enterable while the reminder decision may wait; only the first entry opens.
  let isOpening = false;
  navigation.replace(Routes.CHECK_PIN, {
    mode: 'verify',
    canCancel: false,
    ...transition,
    onSuccess: () => {
      if (isOpening) return;
      isOpening = true;
      pinAuthService.recordAuthentication();
      openHome(navigation, walletId, () =>
        navigation.reset({ index: 0, routes: [{ name: Routes.HOME }] }),
      ).catch(error => {
        logger.error(LOG_TAG, 'Failed to open the wallet after the passcode', error);
        isOpening = false;
      });
    },
  });
}
