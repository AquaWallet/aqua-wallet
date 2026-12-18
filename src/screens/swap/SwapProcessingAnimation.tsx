import React from 'react';
import { StatusBar, View, StyleSheet, useWindowDimensions } from 'react-native';
import LottieView from 'lottie-react-native';

import { AquaIcon } from '../../components/Icon';
import { AquaPrimitiveColors } from '../../theme/colors';
import { useTranslation } from '../../services';
import { useBlockBackButton } from '../../hooks';
import { LoadingTitle } from '../shared';
import type { SwapProcessingAnimationSpec } from './processingAnimation';

const ARTBOARD_WIDTH = 375;
const ARTBOARD_HEIGHT = 812;
const ARTBOARD_LOGO_TOP = 190;
const ARTBOARD_TITLE_TOP = 462;
const LOGO_WIDTH = 220;

export const SwapProcessingAnimation: React.FC<SwapProcessingAnimationSpec> = ({
  animation,
  withLogo,
}) => {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();

  useBlockBackButton();

  const scale = Math.max(width / ARTBOARD_WIDTH, height / ARTBOARD_HEIGHT);
  const artboardTop = (height - ARTBOARD_HEIGHT * scale) / 2;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <LottieView
        source={animation}
        autoPlay
        loop={false}
        resizeMode="cover"
        style={StyleSheet.absoluteFill}
      />
      {withLogo && (
        <View
          style={[styles.overlay, { top: artboardTop + ARTBOARD_LOGO_TOP * scale }]}
          pointerEvents="none"
        >
          <AquaIcon.logo color={AquaPrimitiveColors.palatinateBlue750} size={LOGO_WIDTH} />
        </View>
      )}
      <View
        style={[styles.overlay, { top: artboardTop + ARTBOARD_TITLE_TOP * scale }]}
        pointerEvents="none"
      >
        <LoadingTitle text={t('loadingTitleSwapping')} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AquaPrimitiveColors.aquaBlue300,
  },
  overlay: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
  },
});
