import React, { useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useAquaTheme } from '../../theme/theme';
import { withOpacity } from '../../theme/colors';
import { spacing } from '../../theme/spacing';

export interface FadingHorizontalScrollProps {
  gap: number;
  parentHorizontalPadding?: number;
  children: React.ReactNode;
}

type Side = 'left' | 'right';

const EdgeFade: React.FC<{ side: Side; width: number }> = ({ side, width }) => {
  const { theme } = useAquaTheme();
  const solid = theme.colors.surfaceBackground;
  return (
    <LinearGradient
      pointerEvents="none"
      colors={[solid, withOpacity(solid, 0)]}
      start={{ x: side === 'left' ? 0 : 1, y: 0.5 }}
      end={{ x: side === 'left' ? 1 : 0, y: 0.5 }}
      style={[styles.fade, { width, [side]: 0 }]}
    />
  );
};

export const FadingHorizontalScroll: React.FC<FadingHorizontalScrollProps> = ({
  gap,
  parentHorizontalPadding = spacing.m1,
  children,
}) => {
  const metrics = useRef({ offset: 0, viewportWidth: 0, contentWidth: 0 });
  const [fades, setFades] = useState({ left: false, right: false });

  // Scroll events arrive every frame; only a fade appearing or disappearing re-renders.
  const updateFades = () => {
    const { offset, viewportWidth, contentWidth } = metrics.current;
    // A pixel of slack: the end offset lands on a fractional value on some densities.
    const left = offset > 1;
    const right = offset + viewportWidth < contentWidth - 1;
    setFades(previous =>
      previous.left === left && previous.right === right ? previous : { left, right },
    );
  };

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    metrics.current.offset = event.nativeEvent.contentOffset.x;
    updateFades();
  };
  const onLayout = (event: LayoutChangeEvent) => {
    metrics.current.viewportWidth = event.nativeEvent.layout.width;
    updateFades();
  };
  const onContentSizeChange = (width: number) => {
    metrics.current.contentWidth = width;
    updateFades();
  };

  return (
    <View style={{ marginHorizontal: -parentHorizontalPadding }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap, paddingHorizontal: parentHorizontalPadding }}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onLayout={onLayout}
        onContentSizeChange={onContentSizeChange}
      >
        {children}
      </ScrollView>
      {fades.left && <EdgeFade side="left" width={parentHorizontalPadding} />}
      {fades.right && <EdgeFade side="right" width={parentHorizontalPadding} />}
    </View>
  );
};

const styles = StyleSheet.create({
  fade: {
    position: 'absolute',
    top: 0,
    bottom: 0,
  },
});
