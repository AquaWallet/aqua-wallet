import React from 'react';
import { View, StyleSheet, TouchableOpacity, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../Text/AquaText';
import { AquaIcon } from '../Icon/AquaIcon';
import { AquaSkeleton } from '../AquaSkeleton';
import { useDirectionStyle, forceLTRText, FORCE_LTR_TEXT_STYLE } from '../../theme/rtl';
import { MaskableText } from '../MaskableText/MaskableText';
import { glassSurfaceShadow } from '../../theme/shadow';
import { spacing } from '../../theme/spacing';
import { AquaGlassBackdrop } from '../Surface/GlassBackdrop';

const GLASS_BORDER_WIDTH = 1;

export interface WalletTileProps {
  walletName: string;
  walletBalance?: string;
  isBalanceLoading?: boolean;
  onWalletPressed?: () => void;
  isBalanceVisible?: boolean;
  isShowingFingerprint?: boolean;
  fingerprint?: string;
  style?: ViewStyle;
}

export const WalletTile: React.FC<WalletTileProps> = ({
  walletName,
  walletBalance,
  isBalanceLoading = false,
  onWalletPressed,
  isBalanceVisible = true,
  isShowingFingerprint = false,
  fingerprint,
  style,
}) => {
  const { theme } = useAquaTheme();
  const content = (
    <View style={[styles.container, useDirectionStyle()]}>
      <AquaIcon.wallet size={24} color={theme.colors.textPrimary} />
      <View style={{ width: spacing.s }} />
      <View style={styles.nameContainer}>
        <AquaText.body1SemiBold
          text={walletName}
          maxLines={2}
          style={{ color: theme.colors.textPrimary }}
        />
      </View>
      {isShowingFingerprint ? (
        <AquaText.body2SemiBold
          text={forceLTRText(fingerprint ?? '')}
          style={{
            color: theme.colors.textSecondary,
            ...FORCE_LTR_TEXT_STYLE,
          }}
        />
      ) : isBalanceLoading ? (
        <AquaSkeleton.Group>
          <AquaSkeleton.Text width={60} height={16} />
        </AquaSkeleton.Group>
      ) : (
        <MaskableText
          variant="body2SemiBold"
          text={walletBalance ?? ''}
          visible={isBalanceVisible}
          color={theme.colors.textSecondary}
          style={FORCE_LTR_TEXT_STYLE}
        />
      )}
      <View style={{ width: spacing.s }} />
      <AquaIcon.chevronForward size={18} color={theme.colors.textTertiary} />
    </View>
  );

  return (
    <View
      style={[
        styles.glass,
        glassSurfaceShadow,
        { borderColor: theme.colors.surfaceBorderSecondary },
        style,
      ]}
    >
      <AquaGlassBackdrop borderRadius={spacing.m3 - GLASS_BORDER_WIDTH} />
      <TouchableOpacity onPress={onWalletPressed} disabled={!onWalletPressed} activeOpacity={0.7}>
        {content}
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: spacing.s - GLASS_BORDER_WIDTH,
    paddingBottom: spacing.s - GLASS_BORDER_WIDTH,
    paddingStart: spacing.m1 - GLASS_BORDER_WIDTH,
    paddingEnd: spacing.s - GLASS_BORDER_WIDTH,
  },
  glass: {
    borderRadius: spacing.m3,
    borderWidth: GLASS_BORDER_WIDTH,
  },
  nameContainer: {
    flex: 1,
  },
});
