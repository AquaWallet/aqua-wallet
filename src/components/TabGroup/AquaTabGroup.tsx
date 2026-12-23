import React from 'react';
import { StyleSheet, TouchableOpacity, ViewStyle } from 'react-native';
import { AquaText } from '../Text/AquaText';
import { AquaGlassPill, GLASS_PILL_BORDER_WIDTH } from '../Surface/GlassPill';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';

const TAB_HEIGHT = 32;
const TAB_RADIUS = 28;

export interface AquaTabGroupOption<T extends string> {
  value: T;
  label: string;
}

export interface AquaTabGroupProps<T extends string> {
  options: AquaTabGroupOption<T>[];
  selected: T;
  onChange: (value: T) => void;
  style?: ViewStyle;
}

interface TabProps {
  label: string;
  isActive: boolean;
  onPress: () => void;
}

const Tab: React.FC<TabProps> = ({ label, isActive, onPress }) => {
  const { theme } = useAquaTheme();

  return (
    <TouchableOpacity
      style={[styles.tab, isActive && { backgroundColor: theme.colors.surfaceTertiary }]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="tab"
      accessibilityState={{ selected: isActive }}
    >
      <AquaText.body2SemiBold
        text={label}
        color={isActive ? theme.colors.textPrimary : theme.colors.textTertiary}
      />
    </TouchableOpacity>
  );
};

export function AquaTabGroup<T extends string>({
  options,
  selected,
  onChange,
  style,
}: AquaTabGroupProps<T>): React.ReactElement {
  return (
    <AquaGlassPill style={[styles.track, style]}>
      {options.map(option => (
        <Tab
          key={option.value}
          label={option.label}
          isActive={option.value === selected}
          onPress={() => onChange(option.value)}
        />
      ))}
    </AquaGlassPill>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    padding: spacing.xs - GLASS_PILL_BORDER_WIDTH,
    gap: spacing.xs,
  },
  tab: {
    flex: 1,
    minHeight: TAB_HEIGHT,
    paddingHorizontal: spacing.m1,
    borderRadius: TAB_RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
