import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';

const DOT_SIZE = 6;
const ACTIVE_DOT_WIDTH = 24;
const DOT_GAP = spacing.s;

interface CarouselDotsProps {
  count: number;
  activeIndex: number;
}

export const CarouselDots: React.FC<CarouselDotsProps> = ({ count, activeIndex }) => {
  const { theme } = useAquaTheme();

  return (
    <View style={styles.row}>
      {Array.from({ length: count }).map((_, i) => {
        const active = i === activeIndex;
        return (
          <View
            key={i}
            style={[
              styles.dot,
              {
                width: active ? ACTIVE_DOT_WIDTH : DOT_SIZE,
                backgroundColor: active
                  ? theme.colors.accentBrand
                  : theme.colors.accentBrandTransparent,
              },
            ]}
          />
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: DOT_GAP,
  },
  dot: {
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
  },
});
