import React, { useState, useCallback } from 'react';
import { View, StyleSheet, StatusBar, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AquaText } from '../../components/Text/AquaText';
import { AquaNumpad } from '../../components/send/AquaNumpad';
import { PinDots } from '../../components/Pin/PinDots';
import { AquaIcon } from '../../components/Icon/AquaIcon';
import { useAquaToast } from '../../components/Toast';
import { useAppNavigation } from '../../navigation';
import { useBackToPreviousStep } from '../../hooks';
import { usePinAuth } from '../../services/pin/hooks/usePinAuth';
import { useTranslation } from '../../services';
import { AquaPrimitiveColors } from '../../theme/colors';
import { spacing } from '../../theme/spacing';
import { useDirectionStyle } from '../../theme/rtl';
import { PIN_CONFIG } from '../../services/storage/types';
import type { NumpadKey } from '../../types/numpad';
import { logger } from '../../utils/logger';

const LOG_TAG = 'SetupPin';

const LOGO_CONTENT_GAP = 64;

type SetupPhase = 'enter' | 'confirm';

export const SetupPinScreen: React.FC = () => {
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { showToast } = useAquaToast();
  const { setupPin } = usePinAuth();

  const [phase, setPhase] = useState<SetupPhase>('enter');
  const [pin, setPin] = useState('');
  const [firstPin, setFirstPin] = useState('');
  const [isError, setIsError] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const title = phase === 'enter' ? t('pinScreenEnterTitle') : t('pinScreenReEnterTitle');

  const subtitle = t('pinScreenWarningSubtitle');

  const handleNumpadKey = useCallback(
    (key: NumpadKey) => {
      if (isSaving) return;

      if (key.type === 'backspace') {
        setPin(prev => prev.slice(0, -1));
        setIsError(false);
        return;
      }

      if (key.type === 'number') {
        setPin(prev => {
          const newPin = prev + key.value;

          if (newPin.length === PIN_CONFIG.PIN_LENGTH) {
            setTimeout(() => handlePinComplete(newPin), 100);
          }

          if (newPin.length > PIN_CONFIG.PIN_LENGTH) return prev;
          return newPin;
        });
        setIsError(false);
      }
    },
    [isSaving, phase, firstPin],
  );

  const handleBack = useCallback(() => {
    if (phase === 'confirm') {
      setPin('');
      setFirstPin('');
      setPhase('enter');
      setIsError(false);
    } else {
      navigation.goBack();
    }
  }, [phase, navigation]);

  const allowNextExit = useBackToPreviousStep(phase === 'confirm', handleBack);

  const handlePinComplete = useCallback(
    async (completedPin: string) => {
      if (phase === 'enter') {
        setFirstPin(completedPin);
        setPin('');
        setPhase('confirm');
      } else {
        if (completedPin === firstPin) {
          setIsSaving(true);
          try {
            await setupPin(completedPin);
            showToast(t('pinScreenSuccessTitle'));
            allowNextExit();
            navigation.goBack();
          } catch (error) {
            logger.error(LOG_TAG, 'Failed to save PIN', error);
            setIsSaving(false);
            setIsError(true);
          }
        } else {
          setIsError(true);

          setTimeout(() => {
            setPin('');
            setFirstPin('');
            setPhase('enter');
            setIsError(false);
          }, 600);
        }
      }
    },
    [phase, firstPin, navigation, showToast, setupPin, allowNextExit],
  );

  // Cancel abandons setup outright, unlike Back which only rewinds confirm → enter
  const handleCancel = useCallback(() => {
    allowNextExit();
    navigation.goBack();
  }, [allowNextExit, navigation]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <SafeAreaView style={[styles.safeArea, useDirectionStyle()]} edges={['top', 'bottom']}>
        <TouchableOpacity style={styles.backButton} onPress={handleBack}>
          <AquaIcon.chevronBack size={24} color={AquaPrimitiveColors.palatinateBlue750} />
        </TouchableOpacity>

        <View style={styles.logoContainer}>
          <AquaIcon.logo size={220} color={AquaPrimitiveColors.palatinateBlue750} />
        </View>

        <View style={styles.mainContent}>
          <AquaText.h4SemiBold text={title} style={styles.title} />
          <AquaText.body1 text={subtitle} style={styles.subtitle} />
          <View style={styles.dotsContainer}>
            <PinDots filledCount={pin.length} isError={isError} />
          </View>
        </View>

        <View style={styles.spacer} />

        <View style={styles.numpadContainer}>
          <AquaNumpad
            onKeyPress={handleNumpadKey}
            enabled={!isSaving}
            leftAction={{ label: t('cancel'), onPress: handleCancel }}
            textColor={AquaPrimitiveColors.white}
          />
        </View>
      </SafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AquaPrimitiveColors.aquaBlue300,
  },
  safeArea: {
    flex: 1,
  },
  backButton: {
    paddingHorizontal: spacing.m1,
    paddingVertical: spacing.m1,
    alignSelf: 'flex-start',
  },
  logoContainer: {
    alignItems: 'center',
    marginTop: spacing.s,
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
  subtitle: {
    color: AquaPrimitiveColors.palatinateBlue750,
    opacity: 0.8,
    textAlign: 'center',
    lineHeight: 19,
    marginTop: spacing.m1,
  },
  dotsContainer: {
    marginTop: spacing.m3,
  },
  spacer: {
    flex: 1,
  },
  numpadContainer: {
    paddingHorizontal: spacing.m1,
    paddingBottom: spacing.s,
  },
});
