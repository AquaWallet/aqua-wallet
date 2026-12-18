import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { AquaText } from '../Text/AquaText';
import { AquaAssetIcon, type IconVariant } from '../Icon';
import { AquaLinearProgressIndicator } from '../Progress/Progress';
import { AquaDashedDivider } from '../Divider';
import { Asset } from '../../services';

export interface AquaTransactionSummaryProps {
  asset: Asset;
  assetTicker: string;
  amountCrypto: string;
  amountFiat?: string;
  isPending?: boolean;
  isConfidential?: boolean;
  /** e.g., 'composite' for Lightning */
  iconVariant?: IconVariant;
}

export const AquaTransactionSummary: React.FC<AquaTransactionSummaryProps> = ({
  asset,
  assetTicker,
  amountCrypto,
  amountFiat,
  isPending = false,
  isConfidential = false,
  iconVariant,
}) => {
  const { theme } = useAquaTheme();

  return (
    <View>
      <View style={styles.mainRow}>
        <AquaAssetIcon asset={asset} size={40} variant={iconVariant} />

        <View style={{ width: 16 }} />

        <View style={styles.amountSection}>
          <View style={styles.amountRow}>
            <AquaText.h5SemiBold text={amountCrypto} style={{ color: theme.colors.textPrimary }} />
            <View style={{ width: 4 }} />
            <AquaText.h5SemiBold text={assetTicker} style={{ color: theme.colors.textTertiary }} />
          </View>

          {!isConfidential && amountFiat && (
            <>
              <AquaText.body2Medium
                text={amountFiat}
                style={{ color: theme.colors.textSecondary }}
              />
            </>
          )}
        </View>
      </View>

      <View style={{ height: 24 }} />

      {isPending ? <AquaLinearProgressIndicator barDuration={1000} /> : <AquaDashedDivider />}
    </View>
  );
};

const styles = StyleSheet.create({
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  amountSection: {
    flex: 1,
    rowGap: spacing.xs,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
});
