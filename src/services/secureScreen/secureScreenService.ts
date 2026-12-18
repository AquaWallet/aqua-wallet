import { NativeModules, Platform } from 'react-native';
import { logger } from '../../utils/logger';

const LOG_TAG = 'SecureScreen';

interface INativeSecureScreen {
  setSecure(enabled: boolean): void;
}

// FLAG_SECURE is Android-only; iOS has no equivalent window flag.
function getNativeSecureScreen(): INativeSecureScreen | null {
  if (Platform.OS !== 'android') return null;
  const module = NativeModules.AquaSecureScreen as INativeSecureScreen | undefined;
  if (!module) {
    logger.error(
      LOG_TAG,
      'AquaSecureScreen not linked — screenshots of secret screens are possible',
    );
    return null;
  }
  return module;
}

// Counted, because secure screens stack (phrase → QR): unmounting one must not clear the flag
// while another is still mounted.
class SecureScreenService {
  private holders = 0;

  acquire(): void {
    this.holders += 1;
    if (this.holders === 1) getNativeSecureScreen()?.setSecure(true);
  }

  release(): void {
    if (this.holders === 0) return;
    this.holders -= 1;
    if (this.holders === 0) getNativeSecureScreen()?.setSecure(false);
  }
}

export const secureScreenService = new SecureScreenService();
