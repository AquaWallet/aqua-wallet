import React from 'react';
import { StyleProp, StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native';

import { useAquaTheme } from '../../theme/theme';
import { AquaIcon } from '../Icon/AquaIcon';
import { AquaAddressText } from './AquaAddressText';

export interface AquaAddressRowProps {
  address: string;
  /** Renders a trailing copy button. Omit where the enclosing row owns the copy affordance. */
  onCopy?: (address: string) => void;
  copyAccessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/** A standalone address line with its own copy button. */
export const AquaAddressRow: React.FC<AquaAddressRowProps> = ({
  address,
  onCopy,
  copyAccessibilityLabel,
  style,
}) => {
  const { theme } = useAquaTheme();

  return (
    <View style={[styles.container, style]}>
      <View style={styles.address}>
        <AquaAddressText address={address} />
      </View>
      {onCopy && (
        <TouchableOpacity
          onPress={() => onCopy(address)}
          hitSlop={15}
          accessibilityRole="button"
          accessibilityLabel={copyAccessibilityLabel}
        >
          <AquaIcon.copy size={18} color={theme.colors.textSecondary} />
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  address: {
    flex: 1,
  },
});
