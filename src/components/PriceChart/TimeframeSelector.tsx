import React from 'react';
import { View, TouchableOpacity, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../Text/AquaText';
import { PriceTimeframe, TIMEFRAME_PILLS, useTranslation } from '../../services';

export interface TimeframeSelectorProps {
  selected: PriceTimeframe;
  onChange: (timeframe: PriceTimeframe) => void;
  /** Fires instead of `onChange` when the already-selected pill is tapped. */
  onResetActive?: () => void;
  style?: StyleProp<ViewStyle>;
}

// Memoized: props are stable during a gesture, and the modal re-renders every frame.
export const TimeframeSelector: React.FC<TimeframeSelectorProps> = React.memo(
  ({ selected, onChange, onResetActive, style }) => {
    const { theme } = useAquaTheme();
    const { t } = useTranslation();

    return (
      <View style={[styles.row, style]}>
        {TIMEFRAME_PILLS.map(pill => {
          const isActive = selected === pill.value;
          return (
            <TouchableOpacity
              key={pill.value}
              onPress={() => {
                if (isActive && onResetActive) {
                  onResetActive();
                } else {
                  onChange(pill.value);
                }
              }}
              activeOpacity={0.7}
              accessible={true}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={t('priceChartTimeframeLabel', { label: pill.label })}
              accessibilityHint={
                isActive && onResetActive
                  ? t('priceChartResetZoomHint')
                  : t('priceChartSelectTimeframeHint')
              }
              style={[
                styles.pill,
                {
                  backgroundColor: isActive ? theme.colors.surfaceSelected : 'transparent',
                  borderColor: isActive ? theme.colors.accentBrand : 'transparent',
                },
              ]}
            >
              <AquaText.caption1SemiBold
                text={pill.label}
                style={{
                  color: isActive ? theme.colors.accentBrand : theme.colors.textSecondary,
                }}
              />
            </TouchableOpacity>
          );
        })}
      </View>
    );
  },
);
TimeframeSelector.displayName = 'TimeframeSelector';

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 4,
  },
  pill: {
    flex: 1,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderRadius: 8,
  },
});
