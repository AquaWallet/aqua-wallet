import React, { useCallback } from 'react';
import { useAquaTheme } from '../../theme/theme';
import { AquaIcon } from '../Icon';
import { AquaListItem } from '../ListItem/AquaListItem';
import { useAppNavigation, Routes } from '../../navigation';
import { useApp, useTransactionMetadata, useTranslation } from '../../services';
import type { Asset } from '../../services/wallet/types';

export interface TransactionNoteSectionProps {
  txHash: string;
  asset: Asset;
}

export const TransactionNoteSection: React.FC<TransactionNoteSectionProps> = ({
  txHash,
  asset,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const navigation = useAppNavigation();
  const { currentWallet } = useApp();
  const { metadata, setNote } = useTransactionMetadata(txHash, currentWallet?.id);

  const note = metadata?.note;

  const handleSave = useCallback(
    async (text: string) => {
      await setNote(text, asset);
    },
    [setNote, asset],
  );

  return (
    <AquaListItem
      title={note || t('addNote')}
      onTap={() => navigation.navigate(Routes.ADD_NOTE, { initialNote: note, onSave: handleSave })}
      iconLeading={AquaIcon.edit({
        size: 24,
        color: theme.colors.textPrimary,
      })}
      iconTrailing={<AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />}
    />
  );
};
