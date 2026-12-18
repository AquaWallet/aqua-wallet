import React, { useState } from 'react';
import {
  LayoutChangeEvent,
  ScrollView,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { AquaButton } from '../Button/AquaButton';
import { spacing } from '../../theme';
import type { GiftCardFilterOption } from '../../services';

interface GiftCardCategoryChipsProps {
  options: GiftCardFilterOption[];
  selected: string;
  onChange: (value: string) => void;
  style?: StyleProp<ViewStyle>;
}

export function GiftCardCategoryChips({
  options,
  selected,
  onChange,
  style,
}: GiftCardCategoryChipsProps): React.ReactElement {
  const [containerWidth, setContainerWidth] = useState(0);
  const [naturalWidths, setNaturalWidths] = useState<Record<string, number>>({});

  const gapTotal = spacing.s * Math.max(options.length - 1, 0);
  const naturalTotal = options.reduce(
    (total, option) => total + (naturalWidths[option.value] ?? 0),
    0,
  );
  const measured =
    containerWidth > 0 && options.every(option => naturalWidths[option.value] !== undefined);
  const expand = measured && naturalTotal + gapTotal <= containerWidth;
  const extra = expand ? containerWidth - gapTotal - naturalTotal : 0;

  const handleContainerLayout = (event: LayoutChangeEvent) => {
    setContainerWidth(event.nativeEvent.layout.width);
  };

  const recordNaturalWidth = (value: string, width: number) => {
    if (width <= 0) {
      return;
    }
    setNaturalWidths(prev => (prev[value] !== undefined ? prev : { ...prev, [value]: width }));
  };

  const chip = (option: GiftCardFilterOption, chipStyle?: ViewStyle) => {
    const Chip = option.value === selected ? AquaButton.primary : AquaButton.secondary;
    return (
      <Chip
        key={option.value}
        text={option.label}
        size="small"
        onPress={() => onChange(option.value)}
        style={chipStyle}
      />
    );
  };

  const renderChip = (option: GiftCardFilterOption) => {
    if (expand) {
      const naturalWidth = naturalWidths[option.value];
      return chip(option, { width: naturalWidth + extra * (naturalWidth / naturalTotal) });
    }

    return (
      <View
        key={option.value}
        onLayout={event => recordNaturalWidth(option.value, event.nativeEvent.layout.width)}
      >
        {chip(option)}
      </View>
    );
  };

  if (options.length === 2) {
    return (
      <View style={[styles.row, style]}>
        {options.map(option => chip(option, styles.halfChip))}
      </View>
    );
  }

  return (
    <View style={style} onLayout={handleContainerLayout}>
      {expand ? (
        <View style={styles.row}>{options.map(renderChip)}</View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.content}
        >
          {options.map(renderChip)}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: spacing.s,
  },
  halfChip: {
    flex: 1,
  },
  content: {
    gap: spacing.s,
    paddingRight: spacing.m1,
  },
});
