import React, { useCallback, useMemo } from 'react';
import { View, StyleSheet, Pressable, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { useDirectionStyle, FORCE_LTR_TEXT_STYLE } from '../../theme/rtl';
import { AquaText } from '../Text/AquaText';
import { AquaAssetIcon, type IconVariant } from '../Icon/AquaAssetIcon';
import { Asset } from '../../services';
import { MaskableText } from '../MaskableText/MaskableText';

export interface AquaAccountItemProps {
  asset: Asset;
  assetName: string;
  ticker: string;
  formattedBalance: string;
  formattedFiatBalance?: string;
  /** Only used when the asset has no bundled local icon — a known asset ID always renders its local icon regardless of iconUrl */
  iconUrl?: string;
  onTap?: (assetId: string) => void;
  selected?: boolean;
  /** Whether to show balance amounts or mask them */
  showBalance?: boolean;
  /** Whether to hide balance section completely */
  hideBalance?: boolean;
  textColorTitle?: string;
  textColorSubtitle?: string;
  padding?: ViewStyle['padding'];
  style?: ViewStyle;
  iconVariant?: IconVariant;
}

export const AquaAccountItem: React.FC<AquaAccountItemProps> = ({
  asset,
  assetName,
  ticker,
  formattedBalance,
  formattedFiatBalance,
  iconUrl,
  onTap,
  selected = false,
  showBalance = true,
  hideBalance = false,
  textColorTitle,
  textColorSubtitle,
  padding,
  style,
  iconVariant,
}) => {
  const { theme } = useAquaTheme();

  const handlePress = useCallback(() => {
    if (onTap) {
      // Use setImmediate for better performance (React Native equivalent of addPostFrameCallback)
      setImmediate(() => {
        onTap(asset.id);
      });
    }
  }, [onTap, asset.id]);

  const titleColor = useMemo(
    () => textColorTitle || theme.colors.textPrimary,
    [textColorTitle, theme.colors.textPrimary],
  );

  const subtitleColor = useMemo(
    () => textColorSubtitle || theme.colors.textSecondary,
    [textColorSubtitle, theme.colors.textSecondary],
  );

  // Box geometry lives in styles.contentSelected; only the colors stay inline, since they come from
  // the runtime theme and StyleSheet.create can't read theme.colors.
  const contentStyle = [
    styles.content,
    useDirectionStyle(),
    selected && [
      styles.contentSelected,
      {
        backgroundColor: theme.colors.surfaceSelected,
        borderColor: theme.colors.surfaceBorderSelected,
      },
    ],
    padding != null ? { padding } : undefined,
  ];

  return (
    <Pressable
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: theme.colors.surfacePrimary },
        selected && styles.rowSelected,
        pressed && { opacity: 0.7 },
        style,
      ]}
      onPress={handlePress}
      disabled={!onTap}
      android_ripple={{
        color: theme.colors.surfaceSecondary,
        borderless: false,
      }}
    >
      <View style={contentStyle}>
        <AquaAssetIcon asset={asset} url={iconUrl} size={40} variant={iconVariant} />

        <View style={styles.spacer} />

        <View style={styles.infoContainer}>
          <View style={styles.line}>
            <View style={styles.nameRow}>
              <AquaText.body1SemiBold
                text={assetName}
                style={{ color: titleColor }}
                numberOfLines={1}
              />
              {/* Show the token standard wherever the asset can be selected. */}
              {!!asset.tokenStandard && (
                <AquaText.caption2Medium
                  text={`(${asset.tokenStandard})`}
                  style={{ color: subtitleColor }}
                />
              )}
            </View>
            {!hideBalance && (
              // formattedBalance is already bidi-safe — it comes from format.crypto(),
              // which wraps its own output.
              <MaskableText
                variant="body1SemiBold"
                text={formattedBalance}
                visible={showBalance}
                color={titleColor}
                style={FORCE_LTR_TEXT_STYLE}
              />
            )}
          </View>

          {(!!ticker || (!hideBalance && !!formattedFiatBalance)) && (
            <View style={styles.line}>
              <View style={styles.subtitleCell}>
                {!!ticker && (
                  <AquaText.body2Medium text={ticker} style={{ color: subtitleColor }} />
                )}
              </View>
              {!hideBalance && !!formattedFiatBalance && (
                // formattedFiatBalance is already bidi-safe — it comes from format.fiat(),
                // which wraps its own output.
                <MaskableText
                  variant="body2Medium"
                  text={formattedFiatBalance}
                  visible={showBalance}
                  color={subtitleColor}
                  style={FORCE_LTR_TEXT_STYLE}
                />
              )}
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
};

const styles = StyleSheet.create({
  row: {
    borderRadius: 4,
    overflow: 'hidden',
  },
  rowSelected: {
    padding: spacing.xs,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.m1,
    minHeight: 72,
  },
  contentSelected: {
    borderWidth: 1,
    borderRadius: 4,
    padding: 11,
    minHeight: 0,
  },
  spacer: {
    width: spacing.m1,
  },
  infoContainer: {
    flex: 1,
    justifyContent: 'center',
    rowGap: spacing.xs,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  nameRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  subtitleCell: {
    flex: 1,
  },
});
