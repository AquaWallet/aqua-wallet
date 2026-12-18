import React from 'react';
import { useAquaTheme } from '../../theme/theme';
import { AquaIcon } from '../Icon';
import { AquaDivider } from '../Divider/AquaDivider';
import { AquaListItem } from '../ListItem/AquaListItem';
import { useTranslation } from '../../services';
import type { Asset } from '../../services/wallet/types';

export interface TransactionExplorerLinksProps {
  asset: Asset;
  blindingUrl?: string;
  onViewInExplorer: () => void;
  onViewUnblindedTx: () => void;
}

export const TransactionExplorerLinks: React.FC<TransactionExplorerLinksProps> = ({
  asset,
  blindingUrl,
  onViewInExplorer,
  onViewUnblindedTx,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  return (
    <>
      <AquaListItem
        title={t('viewInExplorer')}
        titleColor={theme.colors.accentBrand}
        iconTrailing={AquaIcon.externalLink({ size: 18, color: theme.colors.textSecondary })}
        onTap={onViewInExplorer}
      />
      {asset.isLiquidNetwork() && blindingUrl && (
        <>
          <AquaDivider color={theme.colors.surfaceBackground} />
          <AquaListItem
            title={t('viewUnblindedTxInExplorer')}
            titleColor={theme.colors.accentBrand}
            iconTrailing={AquaIcon.externalLink({ size: 18, color: theme.colors.textSecondary })}
            onTap={onViewUnblindedTx}
          />
        </>
      )}
    </>
  );
};
