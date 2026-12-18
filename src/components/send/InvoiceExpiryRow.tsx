import React from 'react';
import { useTranslation, useUtils } from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { AquaListItem } from '../ListItem/AquaListItem';

const EXPIRY_WARNING_SECONDS = 60;

export interface InvoiceExpiryRowProps {
  timeRemaining: number;
}

export const InvoiceExpiryRow: React.FC<InvoiceExpiryRowProps> = ({ timeRemaining }) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const { date } = useUtils();

  return (
    <AquaListItem
      title={t('invoiceExpiresIn')}
      subtitleTrailing={date.duration(timeRemaining)}
      subtitleTrailingColor={
        timeRemaining < EXPIRY_WARNING_SECONDS
          ? theme.colors.accentDanger
          : theme.colors.textPrimary
      }
    />
  );
};
