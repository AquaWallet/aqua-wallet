import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { BlurView } from '@react-native-community/blur';
import { AquaPrimitiveColors, withOpacity } from '../../theme/colors';

interface BiometricPromptBlurProps {
  /** Android BlurView only samples the activity window, so a host inside a Modal fills with its own background instead. */
  androidModalFill?: string;
}

export const BiometricPromptBlur: React.FC<BiometricPromptBlurProps> = ({ androidModalFill }) => (
  <View style={StyleSheet.absoluteFill}>
    {Platform.OS === 'android' && androidModalFill ? (
      <View style={[StyleSheet.absoluteFill, { backgroundColor: androidModalFill }]} />
    ) : (
      <BlurView
        blurType="light"
        blurAmount={25}
        overlayColor="transparent"
        style={StyleSheet.absoluteFill}
      />
    )}
    <View style={[StyleSheet.absoluteFill, styles.tint]} />
  </View>
);

const styles = StyleSheet.create({
  tint: {
    backgroundColor: withOpacity(AquaPrimitiveColors.black, 0.1),
  },
});
