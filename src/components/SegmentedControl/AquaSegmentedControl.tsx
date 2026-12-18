import React from 'react';
import { StyleSheet, TouchableOpacity, View, ViewStyle, TextStyle } from 'react-native';
import { AquaText } from '../Text/AquaText';
import { useAquaTheme } from '../../theme/theme';

export interface AquaSegmentedControlOption<T extends string> {
  value: T;
  label: string;
}

export interface AquaSegmentedControlProps<T extends string> {
  options: AquaSegmentedControlOption<T>[];
  selected: T;
  onChange: (value: T) => void;
  style?: ViewStyle;
  inactiveTextStyle?: TextStyle;
}

export function AquaSegmentedControl<T extends string>({
  options,
  selected,
  onChange,
  style,
  inactiveTextStyle,
}: AquaSegmentedControlProps<T>): React.ReactElement {
  const { theme } = useAquaTheme();

  return (
    <View
      style={[styles.container, { backgroundColor: theme.colors.surfaceBorderSecondary }, style]}
    >
      {options.map(option => {
        const isActive = option.value === selected;
        return (
          <TouchableOpacity
            key={option.value}
            style={[
              styles.segment,
              isActive && {
                backgroundColor: theme.colors.surfacePrimary,
              },
            ]}
            onPress={() => onChange(option.value)}
            activeOpacity={0.7}
          >
            <AquaText.body2SemiBold
              text={option.label}
              style={{
                ...(!isActive ? inactiveTextStyle : undefined),
                color: isActive ? theme.colors.textPrimary : theme.colors.textTertiary,
              }}
            />
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    padding: 2,
    borderRadius: 8,
    gap: 2,
  },
  segment: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
