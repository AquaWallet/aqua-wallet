import React from 'react';
import { useTranslation } from '../../services';
import { BiometricType } from '../../services/storage/types';
import type { NumpadKey } from '../../types/numpad';
import { AquaIcon } from '../Icon';
import { AquaNumpad } from '../send/AquaNumpad';

const FINGERPRINT_TYPES: readonly BiometricType[] = [
  BiometricType.TOUCH_ID,
  BiometricType.FINGERPRINT,
];

export interface PasscodeKeyboardProps {
  onKeyPress: (key: NumpadKey) => void;
  enabled?: boolean;
  /** Omitting this leaves the biometric slot empty. */
  onBiometricPress?: () => void;
  /** Overrides `enabled` for the biometric key only. */
  biometricEnabled?: boolean;
  biometricType: BiometricType;
  textColor?: string;
}

export const PasscodeKeyboard: React.FC<PasscodeKeyboardProps> = ({
  onKeyPress,
  enabled = true,
  onBiometricPress,
  biometricEnabled,
  biometricType,
  textColor,
}) => {
  const { t } = useTranslation();

  const biometricIcon = FINGERPRINT_TYPES.includes(biometricType)
    ? AquaIcon.biometricFingerprint
    : AquaIcon.faceId;

  return (
    <AquaNumpad
      onKeyPress={onKeyPress}
      enabled={enabled}
      leftAction={
        onBiometricPress
          ? {
              icon: biometricIcon,
              accessibilityLabel: t('authScreenUnlockWithBiometricsButton'),
              onPress: onBiometricPress,
              enabled: biometricEnabled,
            }
          : null
      }
      textColor={textColor}
    />
  );
};
