import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Animated, View, StyleSheet, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { usePinAuth, PinAuthState, PIN_CONFIG, useUtils, useTranslation } from '../../services';
import { AquaPrimitiveColors, withOpacity } from '../../theme/colors';
import { spacing } from '../../theme/spacing';
import { useDirectionStyle } from '../../theme/rtl';
import type { NumpadKey } from '../../types/numpad';
import { logger } from '../../utils/logger';
import { AquaText } from '../Text/AquaText';
import { AquaButton } from '../Button/AquaButton';
import { AquaIcon } from '../Icon';
import { PasscodeKeyboard } from '../Keyboard/PasscodeKeyboard';
import { PinDots } from './PinDots';

const LOG_TAG = 'PinEntry';

const LOGO_CONTENT_GAP = 64;
const KEYPAD_SCREEN_BOTTOM_GAP = 45;
const ATTEMPTS_WARNING_THRESHOLD = 3;
// Lets the last dot render before verification starts.
const VERIFY_DEFER_MS = 100;
// Outlasts the shake animation so the dots do not empty mid-shake.
const PIN_RESET_DELAY_MS = 400;
const CONTENT_FADE_IN_MS = 300;

export interface PinEntryViewProps {
  onSuccess: () => void;
  /** Omitting this makes the entry undismissable. */
  onCancel?: () => void;
  onBiometricUnlock?: () => void;
  biometricUnlockEnabled?: boolean;
  /** Mirrors in-flight verification for hosts whose back handling sits outside this view. */
  onVerifyingChange?: (verifying: boolean) => void;
  fadeInContent?: boolean;
  /** Offered only while the PIN state cannot be read; omitting it hides the option. */
  onRecover?: () => void;
}

export const PinEntryView: React.FC<PinEntryViewProps> = ({
  onSuccess,
  onCancel,
  onBiometricUnlock,
  biometricUnlockEnabled = true,
  onVerifyingChange,
  fadeInContent = false,
  onRecover,
}) => {
  const { t } = useTranslation();
  const { date } = useUtils();
  const directionStyle = useDirectionStyle();
  const { authState, isLocked, remainingLockSeconds, failedAttempts, verifyPin, biometricState } =
    usePinAuth();

  const [pin, setPin] = useState('');
  const [isError, setIsError] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [showIncorrect, setShowIncorrect] = useState(false);
  const [verifyFailed, setVerifyFailed] = useState(false);
  const [contentOpacity] = useState(() => new Animated.Value(fadeInContent ? 0 : 1));

  const isMountedRef = useRef(true);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      timersRef.current.forEach(clearTimeout);
      timersRef.current = [];
    };
  }, []);

  useEffect(() => {
    Animated.timing(contentOpacity, {
      toValue: 1,
      duration: CONTENT_FADE_IN_MS,
      useNativeDriver: true,
    }).start();
  }, [contentOpacity]);

  const scheduleTimer = useCallback((run: () => void, delayMs: number) => {
    timersRef.current.push(setTimeout(run, delayMs));
  }, []);

  const canCancel = onCancel !== undefined;

  const remainingAttempts =
    PIN_CONFIG.MAX_FAILED_ATTEMPTS - (failedAttempts % PIN_CONFIG.MAX_FAILED_ATTEMPTS);
  const showAttemptsWarning =
    remainingAttempts > 0 && remainingAttempts <= ATTEMPTS_WARNING_THRESHOLD;
  const showReadError = verifyFailed || authState === PinAuthState.UNKNOWN;
  // A verification error while the state reads fine is not what the phrase check can clear.
  const canRecover = onRecover !== undefined && authState === PinAuthState.UNKNOWN;

  const title = showIncorrect ? t('pinScreenIncorrectTitle') : t('pinScreenEnterTitle');

  useEffect(() => {
    onVerifyingChange?.(isVerifying);
  }, [isVerifying, onVerifyingChange]);

  useEffect(() => {
    if (!isLocked && showIncorrect) {
      const timer = setTimeout(() => setShowIncorrect(false), 500);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [isLocked, showIncorrect]);

  const handlePinComplete = useCallback(
    async (completedPin: string) => {
      try {
        const success = await verifyPin(completedPin);
        if (!isMountedRef.current) return;
        setVerifyFailed(false);

        if (success) {
          onSuccess();
        } else {
          setIsError(true);
          setShowIncorrect(true);

          scheduleTimer(() => {
            setPin('');
            setIsError(false);
          }, PIN_RESET_DELAY_MS);
        }
      } catch (error) {
        logger.error(LOG_TAG, 'PIN verification error', error);
        if (!isMountedRef.current) return;
        setPin('');
        setVerifyFailed(true);
      } finally {
        if (isMountedRef.current) setIsVerifying(false);
      }
    },
    [verifyPin, onSuccess, scheduleTimer],
  );

  const exitIfIdle = useCallback(
    (exit: (() => void) | undefined) => {
      if (isVerifying || !exit) return;
      exit();
    },
    [isVerifying],
  );

  const handleCancel = useCallback(() => exitIfIdle(onCancel), [exitIfIdle, onCancel]);

  const handleNumpadKey = useCallback(
    (key: NumpadKey) => {
      if (isVerifying || isLocked) return;

      if (key.type === 'backspace') {
        setPin(prev => prev.slice(0, -1));
        setIsError(false);
        setShowIncorrect(false);
        return;
      }

      if (key.type === 'number') {
        if (pin.length >= PIN_CONFIG.PIN_LENGTH) return;

        const newPin = pin + key.value;
        setPin(newPin);
        setIsError(false);
        setShowIncorrect(false);

        if (newPin.length === PIN_CONFIG.PIN_LENGTH) {
          // The passcode counts as being verified from here, not from when the deferred check
          // starts: leaving during that gap would strand a check that resolves into onSuccess.
          setIsVerifying(true);
          scheduleTimer(() => handlePinComplete(newPin), VERIFY_DEFER_MS);
        }
      }
    },
    [isVerifying, isLocked, pin, handlePinComplete, scheduleTimer],
  );

  return (
    <View style={[styles.container, directionStyle]}>
      <TouchableOpacity
        style={[styles.backButton, !canCancel && styles.backButtonHidden]}
        onPress={handleCancel}
        disabled={!canCancel}
        accessibilityElementsHidden={!canCancel}
        importantForAccessibility={!canCancel ? 'no-hide-descendants' : 'auto'}
      >
        <AquaIcon.chevronBack size={24} color={AquaPrimitiveColors.palatinateBlue750} />
      </TouchableOpacity>

      <View style={styles.logoContainer}>
        <AquaIcon.logo size={220} color={AquaPrimitiveColors.palatinateBlue750} />
      </View>

      <Animated.View style={[styles.mainContent, { opacity: contentOpacity }]}>
        <AquaText.h4SemiBold text={title} style={styles.title} />
        <View style={styles.dotsContainer}>
          <PinDots filledCount={isLocked ? 0 : pin.length} isError={isError} />
        </View>

        {isLocked && (
          <View style={styles.lockoutContainer}>
            <View style={styles.lockoutPill}>
              <AquaText.body2Medium
                text={t('pinScreenLockedCountdownMessage', {
                  timeLeft: date.countdown(remainingLockSeconds),
                })}
                style={styles.lockoutText}
              />
            </View>
          </View>
        )}

        {!isLocked && showReadError && (
          <View style={styles.lockoutContainer}>
            <View style={styles.lockoutPill}>
              <AquaText.body2Medium text={t('pinScreenReadError')} style={styles.lockoutText} />
            </View>
            {canRecover && (
              <AquaButton.tertiary
                text={t('pinUnlockWithSeedButton')}
                onPress={() => exitIfIdle(onRecover)}
                disabled={isVerifying}
                size="small"
                textColor={AquaPrimitiveColors.palatinateBlue750}
                style={styles.recoverButton}
              />
            )}
          </View>
        )}

        {!isLocked && !showReadError && showAttemptsWarning && (
          <View style={styles.lockoutContainer}>
            <View style={styles.lockoutPill}>
              <AquaText.body2Medium
                text={t('pinScreenIncorrectAttemptsRemaining', { count: remainingAttempts })}
                style={styles.lockoutText}
              />
            </View>
          </View>
        )}
      </Animated.View>

      <View style={styles.spacer} />

      <SafeAreaView edges={{ bottom: 'maximum' }} style={styles.numpadSafeArea}>
        <Animated.View style={[styles.numpadContainer, { opacity: contentOpacity }]}>
          <PasscodeKeyboard
            onKeyPress={handleNumpadKey}
            enabled={!isLocked && !isVerifying}
            onBiometricPress={onBiometricUnlock}
            biometricEnabled={biometricUnlockEnabled && !isVerifying}
            biometricType={biometricState.type}
            textColor={AquaPrimitiveColors.white}
          />
        </Animated.View>
      </SafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  backButton: {
    paddingHorizontal: spacing.m1,
    paddingVertical: spacing.m1,
    alignSelf: 'flex-start',
  },
  backButtonHidden: {
    opacity: 0,
  },
  logoContainer: {
    alignItems: 'center',
    marginTop: spacing.s,
  },
  spacer: {
    flex: 1,
  },
  mainContent: {
    padding: spacing.m1,
    marginTop: LOGO_CONTENT_GAP,
  },
  title: {
    color: AquaPrimitiveColors.palatinateBlue750,
    textAlign: 'center',
    lineHeight: 29,
  },
  dotsContainer: {
    marginTop: spacing.m3,
  },
  lockoutContainer: {
    alignItems: 'center',
    marginTop: spacing.m2,
  },
  lockoutPill: {
    backgroundColor: withOpacity(AquaPrimitiveColors.black, 0.85),
    borderRadius: 20,
    paddingHorizontal: spacing.m1,
    paddingVertical: spacing.s,
    shadowColor: AquaPrimitiveColors.black,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.04,
    shadowRadius: 16,
  },
  lockoutText: {
    color: AquaPrimitiveColors.white,
  },
  recoverButton: {
    marginTop: spacing.s,
  },
  numpadSafeArea: {
    paddingBottom: KEYPAD_SCREEN_BOTTOM_GAP,
  },
  numpadContainer: {
    paddingHorizontal: spacing.m1,
  },
});
