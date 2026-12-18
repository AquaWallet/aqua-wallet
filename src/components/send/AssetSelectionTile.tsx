import React, { useCallback } from 'react';
import { View, TouchableOpacity, StyleSheet, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../Text/AquaText';
import { AquaIcon } from '../Icon/AquaIcon';
import { useDirectionStyle, FORCE_LTR_TEXT_STYLE } from '../../theme/rtl';

export interface AssetSelectionTileProps {
  assetId: string;
  assetName: string;
  assetIcon?: React.ReactNode;
  balance?: string;
  fiatBalance?: string;
  subtitle?: string;
  isSelected?: boolean;
  hasChildren?: boolean;
  isExpanded?: boolean;
  onPress: (assetId: string) => void;
  style?: ViewStyle;
}

export const AssetSelectionTile: React.FC<AssetSelectionTileProps> = ({
  assetId,
  assetName,
  assetIcon,
  balance,
  fiatBalance,
  subtitle,
  isSelected = false,
  hasChildren = false,
  isExpanded = false,
  onPress,
  style,
}) => {
  const { theme } = useAquaTheme();

  const handlePress = useCallback(() => {
    onPress(assetId);
  }, [assetId, onPress]);

  return (
    <TouchableOpacity
      onPress={handlePress}
      style={[
        styles.container,
        useDirectionStyle(),
        {
          backgroundColor: isSelected
            ? `${theme.colors.accentBrand}10`
            : theme.colors.surfaceSecondary,
        },
        style,
      ]}
      activeOpacity={0.7}
    >
      {assetIcon && <View style={styles.iconContainer}>{assetIcon}</View>}

      <View style={styles.infoContainer}>
        <AquaText.subtitle
          text={assetName}
          style={{
            color: theme.colors.textPrimary,
            fontFamily: 'Inter-SemiBold',
            marginBottom: subtitle ? 4 : 0,
          }}
        />
        {subtitle && (
          <AquaText.caption1
            text={subtitle}
            style={{
              color: theme.colors.textSecondary,
            }}
          />
        )}
      </View>

      {balance && (
        <View style={styles.balanceContainer}>
          <AquaText.body1
            text={balance}
            style={{
              color: theme.colors.textPrimary,
              textAlign: 'right',
              fontFamily: 'Inter-SemiBold',
              ...FORCE_LTR_TEXT_STYLE,
            }}
          />
          {fiatBalance && (
            <AquaText.caption1
              text={fiatBalance}
              style={{
                color: theme.colors.textTertiary,
                textAlign: 'right',
                marginTop: 2,
                ...FORCE_LTR_TEXT_STYLE,
              }}
            />
          )}
        </View>
      )}

      {hasChildren && (
        <View style={styles.expandIndicator}>
          {isExpanded ? (
            <AquaIcon.chevronDown size={12} color={theme.colors.textSecondary} />
          ) : (
            <AquaIcon.chevronForward size={12} color={theme.colors.textSecondary} />
          )}
        </View>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: 8,
    marginBottom: 1,
  },
  iconContainer: {
    width: 40,
    height: 40,
    marginEnd: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  infoContainer: {
    flex: 1,
  },
  balanceContainer: {
    marginStart: 16,
    alignItems: 'flex-end',
  },
  expandIndicator: {
    marginStart: 12,
    width: 16,
    alignItems: 'center',
  },
});
