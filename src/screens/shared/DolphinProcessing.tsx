import React from 'react';
import { StatusBar, View, StyleSheet, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AquaPrimitiveColors } from '../../theme/colors';
import { AquaIcon, AquaContextualGlassIcon } from '../../components/Icon';
import { useBlockBackButton } from '../../hooks';
import { DolphinAnimationView } from './DolphinAnimationView';
import { LoadingTitle, type ProcessingScreenProps } from './LoadingTitle';

/** Minimum time to show processing animation (one full Lottie cycle: 32 frames / 12 fps = ~2.67s) */
export const MIN_ANIMATION_DURATION_MS = 2700;

const ANIMATION_SIDE_INSET = 29;

export const DolphinProcessing: React.FC<ProcessingScreenProps> = ({ title, onClose }) => {
  const { width: windowWidth } = useWindowDimensions();
  const animationSize = windowWidth - 2 * ANIMATION_SIDE_INSET;
  const insets = useSafeAreaInsets();

  useBlockBackButton(!onClose);

  return (
    // Plain View + hook insets instead of SafeAreaView: the component applies
    // insets a frame late, which shifted the centered content on first paint.
    <View
      style={[
        styles.container,
        {
          backgroundColor: AquaPrimitiveColors.aquaBlue300,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
        },
      ]}
    >
      <StatusBar barStyle="light-content" />
      <View style={styles.header}>
        <View style={styles.headerSpacer} />
        {onClose && (
          <AquaContextualGlassIcon
            icon={<AquaIcon.close color={AquaPrimitiveColors.palatinateBlue750} size={24} />}
            onPress={onClose}
          />
        )}
      </View>

      <View style={styles.mainContent}>
        <View style={styles.messageModule}>
          <DolphinAnimationView size={animationSize} />
          <LoadingTitle text={title} />
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    height: 48,
  },
  headerSpacer: {
    flex: 1,
  },
  mainContent: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 32,
    paddingBottom: 16,
    alignItems: 'center',
  },
  messageModule: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
    gap: 24,
  },
});
