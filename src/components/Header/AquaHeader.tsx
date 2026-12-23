import React, { useState } from 'react';
import {
  View,
  StyleSheet,
  Platform,
  ViewStyle,
  type LayoutChangeEvent,
  type ViewProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { useDirectionStyle } from '../../theme/rtl';
import { AquaIcon } from '../Icon/AquaIcon';
import { VisibilityToggleButton } from '../VisibilityToggle/VisibilityToggleButton';
import { WalletTile } from '../WalletTile/WalletTile';
import { AquaHeaderBackdrop } from '../HeaderBackdrop/AquaHeaderBackdrop';
import { useIsBackdropBlurSupported } from '../GlassBlur/backdropBlur';

export const AQUA_HEADER_TRAILING_INSET = Platform.select({ ios: spacing.m1, default: 0 });

const TOP_ROW_HEIGHT = 24;
const TOP_ROW_TO_TILE_GAP = spacing.m1;
const BACKDROP_FADE_BELOW_HEADER = spacing.m3;
// Figma's Glass/Header Home background blur of 40 is a Gaussian sigma of 20.
const HEADER_BLUR_SIGMA = 20;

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
  logoAccessory?: React.ReactNode;
  onLayout?: ViewProps['onLayout'];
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
  logoAccessory,
  onLayout,
  style,
}) => {
  const { theme } = useAquaTheme();
  const insets = useSafeAreaInsets();
  const [height, setHeight] = useState(0);
  const topRowBottom = insets.top + paddingTop + TOP_ROW_HEIGHT;
  const tileTop = topRowBottom + TOP_ROW_TO_TILE_GAP;
  const tileMiddle = (tileTop + height) / 2;
  const isBlurred = useIsBackdropBlurSupported();

  const handleLayout = (event: LayoutChangeEvent) => {
    setHeight(event.nativeEvent.layout.height);
    onLayout?.(event);
  };

  return (
    <View
      style={[useDirectionStyle(), { paddingTop: insets.top + paddingTop }, style]}
      onLayout={handleLayout}
    >
      {height > 0 && (
        <AquaHeaderBackdrop
          {...(isBlurred
            ? {
                height: tileMiddle,
                rampSolidEnd: insets.top,
                rampFadeEnd: tileMiddle,
                blur: { sigma: HEADER_BLUR_SIGMA, fullEnd: tileTop },
              }
            : {
                height: height + BACKDROP_FADE_BELOW_HEADER,
                rampSolidEnd: tileMiddle,
                rampFadeEnd: height + BACKDROP_FADE_BELOW_HEADER,
              })}
        />
      )}
      <View style={styles.topRow}>
        <View style={{ width: spacing.m1 }} />
        <View style={styles.logoContainer}>
          <AquaIcon.logo size={129} color={theme.colors.textPrimary} />
        </View>
        {logoAccessory && <View style={styles.logoAccessory}>{logoAccessory}</View>}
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

      <View style={{ height: TOP_ROW_TO_TILE_GAP }} />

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
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: TOP_ROW_HEIGHT,
  },
  logoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logoAccessory: {
    marginStart: spacing.s,
  },
  walletTileContainer: {
    marginHorizontal: spacing.m1,
  },
});
