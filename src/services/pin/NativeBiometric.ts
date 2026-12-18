// Android uses the native prompt; other platforms fall back to the challenge flow.
import { NativeModules, Platform } from 'react-native';
import { logger } from '../../utils/logger';

const LOG_TAG = 'NativeBiometric';

export enum BiometricAvailability {
  Available = 'available',
  NoneEnrolled = 'noneEnrolled',
  NoHardware = 'noHardware',
  Unavailable = 'unavailable',
}

export interface BiometricCapability {
  status: BiometricAvailability;
  /** Hardware the device advertises, not the modality that satisfied a prompt. */
  type: string;
}

export interface INativeBiometric {
  canAuthenticate(): Promise<BiometricCapability>;
  authenticate(title: string, subtitle: string, cancelLabel: string): Promise<boolean>;
}

let missingModuleReported = false;

export function getNativeBiometric(): INativeBiometric | null {
  if (Platform.OS !== 'android') {
    return null;
  }

  const module = NativeModules.AquaBiometric as INativeBiometric | undefined;
  if (!module) {
    if (!missingModuleReported) {
      missingModuleReported = true;
      logger.error(LOG_TAG, 'AquaBiometric not linked — falling back to the challenge flow');
    }
    return null;
  }

  return module;
}
