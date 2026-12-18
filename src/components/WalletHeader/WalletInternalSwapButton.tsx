import React, { memo, useCallback } from 'react';
import { TouchableOpacity, View, StyleSheet, ActivityIndicator } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../Text/AquaText';
import { AquaIcon } from '../Icon/AquaIcon';
import { useTranslation } from '../../services';

export interface WalletInternalSwapButtonProps {
  onPress: () => void;
  isLoading?: boolean;
}

export const WalletInternalSwapButton: React.FC<WalletInternalSwapButtonProps> = memo(
  ({ onPress, isLoading = false }) => {
    const { theme } = useAquaTheme();
    const { t } = useTranslation();

    // swapButtonForeground: white in dark mode, charcoal (gray1000) in light mode
    // This maps to textPrimary in our theme system
    const foregroundColor = theme.colors.textPrimary;

    const handlePress = useCallback(() => {
      if (!isLoading) {
        onPress();
      }
    }, [isLoading, onPress]);

    return (
      <TouchableOpacity
        onPress={handlePress}
        disabled={isLoading}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={t('swap')}
        accessibilityState={{ disabled: isLoading }}
        style={[
          styles.button,
          {
            borderColor: foregroundColor,
            opacity: isLoading ? 0.5 : 1,
          },
        ]}
      >
        {isLoading ? (
          <ActivityIndicator color={foregroundColor} size="small" />
        ) : (
          <View style={styles.content}>
            <View style={styles.iconSpacer} />
            <AquaIcon.swap color={foregroundColor} size={10} />
            <View style={styles.textSpacer} />
            <AquaText.body2SemiBold text={t('swap')} style={{ color: foregroundColor }} />
          </View>
        )}
      </TouchableOpacity>
    );
  },
);

WalletInternalSwapButton.displayName = 'WalletInternalSwapButton';

const styles = StyleSheet.create({
  button: {
    height: 33,
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 15,
    paddingVertical: 9,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconSpacer: {
    width: 1,
  },
  textSpacer: {
    width: 9,
  },
});
