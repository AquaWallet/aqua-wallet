import React from 'react';
import { View, TouchableOpacity, StyleSheet, ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAquaTheme } from '../../theme/theme';
import type { ThemeMode } from '../../theme/theme';
import type { TranslationKey } from '../../i18n';
import { AquaText } from '../Text/AquaText';
import { AquaIcon, type AquaIconProps } from '../Icon/AquaIcon';

type TabIconFn = (props: AquaIconProps) => React.ReactElement;

const TABS: Array<{ mode: ThemeMode; Icon: TabIconFn; labelKey: TranslationKey }> = [
  { mode: 'light', Icon: AquaIcon.sun, labelKey: 'themesSettingsScreenItemLight' },
  { mode: 'system', Icon: AquaIcon.moonEclipse, labelKey: 'themesSettingsScreenItemSystem' },
  { mode: 'dark', Icon: AquaIcon.moon, labelKey: 'themesSettingsScreenItemDark' },
];

export interface ThemeModeToggleProps {
  value: ThemeMode;
  onChange: (mode: ThemeMode) => void;
  style?: ViewStyle;
}

export const ThemeModeToggle: React.FC<ThemeModeToggleProps> = ({ value, onChange, style }) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  return (
    <View
      style={[styles.container, { backgroundColor: theme.colors.surfaceBorderSecondary }, style]}
      accessibilityRole="radiogroup"
      accessibilityLabel={t('themeSettingsModeAccessibilityLabel')}
    >
      {TABS.map(({ mode, Icon, labelKey }) => {
        const isActive = value === mode;
        const label = t(labelKey);
        return (
          <TouchableOpacity
            key={mode}
            style={[
              styles.tab,
              isActive
                ? [styles.tabActive, { backgroundColor: theme.colors.surfacePrimary }]
                : styles.tabInactive,
            ]}
            onPress={() => onChange(mode)}
            activeOpacity={0.7}
            accessibilityRole="radio"
            accessibilityState={{ checked: isActive }}
            accessibilityLabel={t('themeSettingsModeOptionAccessibilityLabel', { mode: label })}
          >
            <Icon
              color={isActive ? theme.colors.textPrimary : theme.colors.textTertiary}
              size={18}
            />
            {isActive && <AquaText.body2SemiBold text={label} color={theme.colors.textPrimary} />}
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    borderRadius: 300,
    padding: 2,
    gap: 2,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 16,
    borderRadius: 300,
  },
  // Figma widths as flex ratios so the pill keeps a constant proportion (≈153px at design width).
  tabInactive: {
    flex: 91,
  },
  tabActive: {
    flex: 153,
  },
});
