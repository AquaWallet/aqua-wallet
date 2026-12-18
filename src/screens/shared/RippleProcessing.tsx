import React from 'react';
import { StatusBar, View, StyleSheet } from 'react-native';
import LottieView from 'lottie-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AquaPrimitiveColors } from '../../theme/colors';
import { AquaIcon, AquaContextualGlassIcon } from '../../components/Icon';
import { useBlockBackButton } from '../../hooks';
import { LoadingTitle, type ProcessingScreenProps } from './LoadingTitle';
import { dropRipples } from '../../assets/animations';

export const RippleProcessing: React.FC<ProcessingScreenProps> = ({ title, onClose }) => {
  const insets = useSafeAreaInsets();

  useBlockBackButton(!onClose);

  return (
    <View style={[styles.container, { backgroundColor: AquaPrimitiveColors.aquaBlue300 }]}>
      <StatusBar barStyle="light-content" />
      <LottieView
        source={dropRipples()}
        autoPlay
        loop
        resizeMode="cover"
        style={StyleSheet.absoluteFill}
      />
      <View style={[StyleSheet.absoluteFill, styles.mainContent]} pointerEvents="none">
        <AquaIcon.logo color={AquaPrimitiveColors.palatinateBlue750} size={220} />
        <LoadingTitle text={title} />
      </View>
      {onClose && (
        <View style={[styles.header, { marginTop: insets.top }]}>
          <AquaContextualGlassIcon
            icon={<AquaIcon.close color={AquaPrimitiveColors.palatinateBlue750} size={24} />}
            onPress={onClose}
          />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  mainContent: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 24,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 16,
    height: 48,
  },
});
