import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../Text/AquaText';
import type { XTick } from './PriceChartLabels';
import { X_AXIS_BAR_HEIGHT, X_AXIS_BAR_PADDING_V, X_LABEL_PILL_W } from './chartLayout';

const PILL_ALPHA = 'CC'; // #RRGGBB + AA, 80%
// Centres a caption1 pill on its value.
const PILL_HALF_HEIGHT = 10;

export interface ChartXAxisLabelsProps {
  ticks: readonly XTick[];
  /** Parallel to `ticks`: each tick's position as a fraction of `width`. */
  fractions: readonly number[];
  width: number;
}

export const ChartXAxisLabels: React.FC<ChartXAxisLabelsProps> = ({ ticks, fractions, width }) => {
  const { theme } = useAquaTheme();

  return (
    <View style={[styles.xAxisBar, { backgroundColor: theme.colors.surfacePrimary }]}>
      {ticks.map((tick, i) => (
        <View
          key={tick.ts}
          style={[styles.xLabelTile, { left: fractions[i] * width - X_LABEL_PILL_W / 2 }]}
        >
          <AquaText.caption2SemiBold
            text={tick.label}
            maxLines={1}
            style={{ color: theme.colors.textTertiary }}
          />
        </View>
      ))}
    </View>
  );
};

export interface ChartYAxisLabelsProps {
  labels: readonly string[];
  /** Parallel to `labels`: each label's centre in chart pixels. */
  centerYs: readonly number[];
  /** The live price, highlighted in the trend colour; caller decides when it is in bounds. */
  lastPrice?: { centerY: number; text: string; color: string } | null;
}

export const ChartYAxisLabels: React.FC<ChartYAxisLabelsProps> = ({
  labels,
  centerYs,
  lastPrice,
}) => {
  const { theme } = useAquaTheme();

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      {labels.map((label, i) => (
        <View
          key={i}
          style={[
            styles.yLabelPill,
            {
              top: centerYs[i] - PILL_HALF_HEIGHT,
              backgroundColor: theme.colors.surfacePrimary + PILL_ALPHA,
            },
          ]}
        >
          <AquaText.caption1SemiBold text={label} style={{ color: theme.colors.textTertiary }} />
        </View>
      ))}

      {/* Last, so it covers any Y label it lands on. */}
      {lastPrice && (
        <View
          style={[
            styles.yLabelPill,
            { top: lastPrice.centerY - PILL_HALF_HEIGHT, backgroundColor: lastPrice.color },
          ]}
        >
          <AquaText.caption1SemiBold
            text={lastPrice.text}
            style={{ color: theme.colors.surfacePrimary }}
          />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  xAxisBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: X_AXIS_BAR_HEIGHT,
    paddingVertical: X_AXIS_BAR_PADDING_V,
  },
  xLabelTile: {
    position: 'absolute',
    top: X_AXIS_BAR_PADDING_V,
    bottom: X_AXIS_BAR_PADDING_V,
    width: X_LABEL_PILL_W,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yLabelPill: {
    position: 'absolute',
    left: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
});
