import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { glassSurfaceShadow } from '../../theme/shadow';
import { spacing } from '../../theme/spacing';
import { AquaGlassBackdrop } from './GlassBackdrop';

export const GLASS_PILL_BORDER_WIDTH = 1;
const GLASS_PILL_RADIUS = spacing.m3;

export interface AquaGlassPillProps extends Pick<ViewProps, 'collapsable'> {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  ref?: React.Ref<React.ComponentRef<typeof View>>;
}

export const AquaGlassPill: React.FC<AquaGlassPillProps> = ({
  children,
  style,
  ref,
  collapsable,
}) => {
  const { theme } = useAquaTheme();

  return (
    <View
      ref={ref}
      collapsable={collapsable}
      style={[
        styles.pill,
        glassSurfaceShadow,
        { borderColor: theme.colors.surfaceBorderSecondary },
        style,
      ]}
    >
      <AquaGlassBackdrop borderRadius={GLASS_PILL_RADIUS - GLASS_PILL_BORDER_WIDTH} />
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  pill: {
    borderRadius: GLASS_PILL_RADIUS,
    borderWidth: GLASS_PILL_BORDER_WIDTH,
  },
});
