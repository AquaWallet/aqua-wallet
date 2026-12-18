import React from 'react';
import { View, StyleSheet, Pressable, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { AquaText } from '../Text/AquaText';
import { MaskableText } from '../MaskableText/MaskableText';
import { AquaAssetIcon } from '../Icon/AquaAssetIcon';
import { Asset, useTranslation } from '../../services';

export interface AquaAccountBalanceProps {
  asset: Asset;
  title?: string;
  amount: string;
  ticker: string;
  fiatAmount?: string;
  isBalanceVisible?: boolean;
  iconUrl?: string;
  onTap?: (assetId: string) => void;
  style?: ViewStyle;
}

export const AquaAccountBalance: React.FC<AquaAccountBalanceProps> = ({
  asset,
  title,
  amount,
  ticker,
  fiatAmount,
  isBalanceVisible = true,
  iconUrl,
  onTap,
  style,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  const handlePress = () => {
    if (onTap) {
      setImmediate(() => {
        onTap(asset.id);
      });
    }
  };

  return (
    <Pressable
      style={[styles.card, { backgroundColor: theme.colors.surfacePrimary }, style]}
      onPress={handlePress}
      disabled={!onTap}
      android_ripple={{
        color: theme.colors.surfaceSecondary,
        borderless: false,
      }}
    >
      {({ pressed }) => (
        <View style={[styles.content, pressed && { opacity: 0.7 }]}>
          <View style={styles.balanceInfo}>
            <AquaText.body2SemiBold
              text={title ?? t('balance')}
              style={{ color: theme.colors.textSecondary }}
            />
            <View style={styles.amountRow}>
              <MaskableText
                variant="h5SemiBold"
                text={amount}
                visible={isBalanceVisible}
                color={theme.colors.textPrimary}
              />
              <View style={{ width: spacing.xs }} />
              <AquaText.h5SemiBold text={ticker} style={{ color: theme.colors.textTertiary }} />
            </View>
            {fiatAmount && (
              <MaskableText
                variant="body2Medium"
                text={fiatAmount}
                visible={isBalanceVisible}
                color={theme.colors.textSecondary}
              />
            )}
          </View>

          <AquaAssetIcon asset={asset} url={iconUrl} size={40} />
        </View>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 8,
    overflow: 'hidden',
  },
  content: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: spacing.m1,
    gap: spacing.m1,
  },
  balanceInfo: {
    flex: 1,
    justifyContent: 'center',
    rowGap: spacing.xs,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
});
