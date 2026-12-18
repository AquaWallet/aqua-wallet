import React, { useEffect, useState } from 'react';
import { Animated, Modal, Platform, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';
import { AquaIcon, BiometricPromptBlur, PinEntryView } from '../../components';
import { useApp, useAppSettings, useAutoLock } from '../../services';
import { useReportAppLock } from '../../contexts';
import { AquaPrimitiveColors } from '../../theme/colors';
import { spacing } from '../../theme/spacing';
import { SPLASH_LOGO_WIDTH, logoTransitionTiming, splashLogoWindowTop } from '../splash/splashLogo';

interface LockHostProps {
  visible: boolean;
  onShow: () => void;
  children: React.ReactNode;
}

const ignoreHardwareBack = () => {};

const HOST_SHOW_FALLBACK_MS = 1000;

// iOS uses FullWindowOverlay because a root-level RN Modal cannot present over an open AquaModalSheet.
// Android keeps one stable Modal; remounting it or changing its native props recreates the Dialog.
const LockHost: React.FC<LockHostProps> = ({ visible, onShow, children }) => {
  if (Platform.OS === 'ios') {
    return visible ? <FullWindowOverlay>{children}</FullWindowOverlay> : null;
  }

  return (
    <Modal
      visible={visible}
      animationType="none"
      statusBarTranslucent
      onRequestClose={ignoreHardwareBack}
      onShow={onShow}
    >
      {children}
    </Modal>
  );
};

export const LockedWalletModal: React.FC = () => {
  const { currentWallet } = useApp();
  const { autoLockDuration } = useAppSettings();
  const {
    isLocked,
    isAuthenticating,
    showPasscode,
    showBiometricKey,
    biometricKeyEnabled,
    onUnlockWithBiometrics,
    onPasscodeSuccess,
  } = useAutoLock({ currentWallet, autoLockDuration });

  // Screens that must not draw over the cover read this through useIsAppLocked().
  useReportAppLock(isLocked);

  // Use measured layout because iOS overlay insets can differ from useSafeAreaInsets().
  const [hostHeight, setHostHeight] = useState<number | null>(null);
  const [contentTop, setContentTop] = useState<number | null>(null);
  const centerOffset =
    hostHeight === null || contentTop === null
      ? null
      : splashLogoWindowTop(hostHeight) - contentTop - spacing.xl1;
  const canGlide = centerOffset !== null;

  const [glideProgress] = useState(() => new Animated.Value(0));
  const [isPasscodeRevealed, setIsPasscodeRevealed] = useState(false);
  // Android Modal appears only after resume, so wait for onShow before starting the glide.
  const [isAndroidHostShown, setIsAndroidHostShown] = useState(false);
  const isHostShown = Platform.OS === 'ios' ? isLocked : isAndroidHostShown;

  useEffect(() => {
    if (!isLocked) {
      glideProgress.setValue(0);
      setIsPasscodeRevealed(false);
      setIsAndroidHostShown(false);
      return undefined;
    }
    if (!showPasscode) return undefined;
    if (!isHostShown) {
      const fallback = setTimeout(() => setIsAndroidHostShown(true), HOST_SHOW_FALLBACK_MS);
      return () => clearTimeout(fallback);
    }
    if (!canGlide) {
      setIsPasscodeRevealed(true);
      return undefined;
    }
    logoTransitionTiming(glideProgress, 1).start(({ finished }) => {
      if (finished) setIsPasscodeRevealed(true);
    });
    return undefined;
  }, [isLocked, showPasscode, isHostShown, canGlide, glideProgress]);

  return (
    <LockHost visible={isLocked} onShow={() => setIsAndroidHostShown(true)}>
      <SafeAreaView
        style={styles.safeArea}
        edges={['top']}
        onLayout={event => setHostHeight(event.nativeEvent.layout.height)}
      >
        <StatusBar barStyle="light-content" />
        <View style={styles.content} onLayout={event => setContentTop(event.nativeEvent.layout.y)}>
          {isPasscodeRevealed ? (
            <PinEntryView
              onSuccess={onPasscodeSuccess}
              onBiometricUnlock={showBiometricKey ? onUnlockWithBiometrics : undefined}
              biometricUnlockEnabled={biometricKeyEnabled}
              fadeInContent
            />
          ) : (
            <Animated.View
              style={[
                styles.coverLogo,
                centerOffset === null
                  ? styles.hidden
                  : {
                      transform: [
                        {
                          translateY: glideProgress.interpolate({
                            inputRange: [0, 1],
                            outputRange: [centerOffset, 0],
                          }),
                        },
                      ],
                    },
              ]}
            >
              <AquaIcon.logo
                size={SPLASH_LOGO_WIDTH}
                color={AquaPrimitiveColors.palatinateBlue750}
              />
            </Animated.View>
          )}
        </View>
        {isPasscodeRevealed && isAuthenticating && (
          <BiometricPromptBlur androidModalFill={AquaPrimitiveColors.aquaBlue300} />
        )}
      </SafeAreaView>
    </LockHost>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: AquaPrimitiveColors.aquaBlue300,
  },
  content: {
    flex: 1,
  },
  coverLogo: {
    alignItems: 'center',
    marginTop: spacing.xl1,
  },
  hidden: {
    opacity: 0,
  },
});
