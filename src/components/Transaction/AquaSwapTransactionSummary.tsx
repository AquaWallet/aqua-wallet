import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { AquaText } from '../Text/AquaText';
import { AquaAssetIcon } from '../Icon';
import { AquaLinearProgressIndicator } from '../Progress/Progress';
import { AquaIcon } from '../Icon/AquaIcon';
import { Asset, useTranslation } from '../../services';
import { AquaDashedDivider } from '../Divider';

export interface AquaSwapTransactionSummaryProps {
  fromAsset: Asset;
  fromAssetTicker: string;
  fromAmountCrypto: string;
  toAsset: Asset;
  toAssetTicker: string;
  toAmountCrypto: string;
  isPending?: boolean;
}

export const AquaSwapTransactionSummary: React.FC<AquaSwapTransactionSummaryProps> = ({
  fromAsset,
  fromAssetTicker,
  fromAmountCrypto,
  toAsset,
  toAssetTicker,
  toAmountCrypto,
  isPending = false,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  return (
    <View style={styles.summary}>
      <View style={styles.row}>
        <View style={styles.rowLeft}>
          <AquaText.caption1SemiBold
            text={t('from')}
            style={{ color: theme.colors.textSecondary }}
          />
          <View style={styles.amountContainer}>
            <AquaText.subtitleSemiBold text={fromAmountCrypto} />
            <AquaText.subtitleSemiBold
              text={` ${fromAssetTicker}`}
              style={{ color: theme.colors.textTertiary }}
            />
          </View>
        </View>
        <AquaAssetIcon asset={fromAsset} size={32} />
      </View>

      <View style={styles.dividerContainer}>
        <View style={{ flex: 1 }}>
          {isPending ? <AquaLinearProgressIndicator barDuration={1000} /> : <AquaDashedDivider />}
        </View>
        <AquaIcon.arrowDown size={18} color={theme.colors.textTertiary} />
      </View>

      <View style={styles.row}>
        <View style={styles.rowLeft}>
          <AquaText.caption1SemiBold text={t('to')} style={{ color: theme.colors.textSecondary }} />
          <View style={styles.amountContainer}>
            <AquaText.subtitleSemiBold text={toAmountCrypto} />
            <AquaText.subtitleSemiBold
              text={` ${toAssetTicker}`}
              style={{ color: theme.colors.textTertiary }}
            />
          </View>
        </View>
        <AquaAssetIcon asset={toAsset} size={32} />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  summary: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rowLeft: {
    flex: 1,
    rowGap: spacing.xs,
  },
  amountContainer: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  dividerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 7, // Centers 18px arrow with 32px icon: (32 - 18) / 2
    gap: 8,
  },
});
