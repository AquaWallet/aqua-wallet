import React from 'react';
import { useAquaTheme } from '../../theme/theme';
import { useTranslation } from '../../services';
import type { Asset } from '../../services';
import { AquaListItem } from '../ListItem/AquaListItem';
import { TransactionDetailsCard } from './TransactionDetailsCard';

interface TransactionFeesCardProps {
  feeFiat?: string;
  feeCrypto?: string;
  networkFeeAsset?: Asset;
  isTaxiFee?: boolean;
}

export const TransactionFeesCard: React.FC<TransactionFeesCardProps> = ({
  feeFiat,
  feeCrypto,
  networkFeeAsset,
  isTaxiFee,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const networkRowAsset = feeCrypto ? networkFeeAsset : undefined;

  return (
    <TransactionDetailsCard>
      <AquaListItem
        title={t('totalFees')}
        titleTrailing={feeFiat}
        titleTrailingColor={theme.colors.textPrimary}
        subtitleTrailing={feeCrypto || t('notAvailable')}
        showSeparator={networkRowAsset !== undefined}
      />
      {networkRowAsset && (
        <AquaListItem
          title={
            isTaxiFee
              ? t('sideSwapFee')
              : networkRowAsset.isLiquidNetwork()
              ? t('liquidNetworkFee')
              : t('swapReviewBitcoinNetworkFee')
          }
          subtitleTrailing={feeCrypto}
        />
      )}
    </TransactionDetailsCard>
  );
};
