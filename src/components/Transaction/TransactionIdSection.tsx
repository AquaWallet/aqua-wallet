import React from 'react';
import { useAquaTheme } from '../../theme/theme';
import { AquaDivider } from '../Divider/AquaDivider';
import { useTranslation } from '../../services';
import { TransactionCopyableIdRow } from './TransactionDetailRows';
import {
  TransactionExplorerLinks,
  type TransactionExplorerLinksProps,
} from './TransactionExplorerLinks';

export interface TransactionIdSectionProps extends TransactionExplorerLinksProps {
  txId: string;
  onCopyTxId: () => void;
}

export const TransactionIdSection: React.FC<TransactionIdSectionProps> = ({
  txId,
  onCopyTxId,
  ...explorerLinks
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  return (
    <>
      <TransactionCopyableIdRow title={t('transactionID')} id={txId} onCopy={onCopyTxId} />
      <AquaDivider color={theme.colors.surfaceBackground} />
      <TransactionExplorerLinks {...explorerLinks} />
    </>
  );
};
