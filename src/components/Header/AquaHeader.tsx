import React from 'react';
import { View, StyleSheet, Platform, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { useDirectionStyle } from '../../theme/rtl';
import { AquaIcon } from '../Icon/AquaIcon';
import { VisibilityToggleButton } from '../VisibilityToggle/VisibilityToggleButton';
import { WalletTile } from '../WalletTile/WalletTile';

export const AQUA_HEADER_TRAILING_INSET = Platform.select({ ios: spacing.m1, default: 0 });

export interface AquaHeaderProps {
  showNotifications?: boolean;
  paddingTop?: number;
  walletName?: string;
  walletBalance?: string;
  isBalanceLoading?: boolean;
  isBalanceVisible: boolean;
  onBalanceVisibilityChanged?: (visible: boolean) => void;
  onWalletPressed?: () => void;
  healthChecker?: React.ReactNode;
  style?: ViewStyle;
}

export const AquaHeader: React.FC<AquaHeaderProps> = ({
  showNotifications = false,
  paddingTop = spacing.m1,
  walletName,
  walletBalance,
  isBalanceLoading = false,
  isBalanceVisible,
  onBalanceVisibilityChanged,
  onWalletPressed,
  healthChecker,
  style,
}) => {
  const { theme } = useAquaTheme();
  const insets = useSafeAreaInsets();

  // Convert glassBackground (30% opacity) to 80% opacity
  const glassBackgroundRgb = theme.colors.glassBackground.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  const headerBackground = glassBackgroundRgb
    ? `rgba(${glassBackgroundRgb[1]}, ${glassBackgroundRgb[2]}, ${glassBackgroundRgb[3]}, 0.8)`
    : theme.colors.glassBackground;

  return (
    <View
      style={[
        styles.container,
        useDirectionStyle(),
        {
          backgroundColor: headerBackground,
          paddingTop: insets.top + paddingTop,
        },
        style,
      ]}
    >
      <View style={styles.topRow}>
        <View style={{ width: spacing.m1 }} />
        <View style={styles.logoContainer}>
          <AquaIcon.logo size={129} color={theme.colors.textPrimary} />
        </View>
        {healthChecker || <View />}
        <View style={{ flex: 1 }} />
        <VisibilityToggleButton
          size={24}
          isBalanceVisible={isBalanceVisible}
          onBalanceVisibilityChanged={onBalanceVisibilityChanged}
        />
        <View style={{ width: spacing.s }} />
        {showNotifications ? (
          <>
            {/* TODO: Add notification icon when implemented */}
            <View style={{ width: 12 }} />
          </>
        ) : (
          <View style={{ width: spacing.s }} />
        )}
      </View>

      <View style={{ height: spacing.m1 }} />

      {/* Wallet tile - always shown, even without a wallet name (allows wallet selection) */}
      <View style={styles.walletTileContainer}>
        <WalletTile
          walletName={walletName || ''}
          walletBalance={walletBalance}
          isBalanceLoading={isBalanceLoading}
          isBalanceVisible={isBalanceVisible}
          onWalletPressed={onWalletPressed}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
    // Note: Don't use overflow: 'hidden' as it clips the wallet tile's shadow
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 24,
  },
  logoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  walletTileContainer: {
    marginHorizontal: spacing.m1,
  },
});
