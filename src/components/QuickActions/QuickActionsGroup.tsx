import React from 'react';
import { View, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../Text/AquaText';

// On iOS, the nudge breaks vertical centering
const ICON_TOP_NUDGE = Platform.select({ ios: 0, default: 1 });

export interface QuickActionItem {
  label: string;
  icon: React.ReactNode;
  onTap: () => void;
}

export interface AquaQuickActionsGroupProps {
  items: QuickActionItem[];
}

export const AquaQuickActionsGroup: React.FC<AquaQuickActionsGroupProps> = ({ items }) => {
  const { theme } = useAquaTheme();

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surfaceSecondary }]}>
      {items.map(item => (
        <TouchableOpacity
          key={item.label}
          style={[styles.actionItem, { backgroundColor: theme.colors.surfacePrimary }]}
          onPress={item.onTap}
          activeOpacity={0.7}
        >
          <View style={styles.iconContainer}>{item.icon}</View>
          <AquaText.body2SemiBold text={item.label} style={{ color: theme.colors.textPrimary }} />
        </TouchableOpacity>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
  },
  actionItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 16,
  },
  iconContainer: {
    width: 18,
    height: 18,
    marginRight: 4,
    marginTop: ICON_TOP_NUDGE,
  },
});
