import React from 'react';
import { AquaModalSheet } from '../Modal/AquaModalSheet';
import { AquaIcon } from '../Icon/AquaIcon';
import { useAquaTheme } from '../../theme/theme';
import { useTranslation } from '../../services';

export interface InsufficientBalanceSheetProps {
  visible: boolean;
  onClose: () => void;
  currentBalance?: string;
  requiredAmount?: string;
}

export const InsufficientBalanceSheet: React.FC<InsufficientBalanceSheetProps> = ({
  visible,
  onClose,
  currentBalance,
  requiredAmount,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  const message =
    currentBalance && requiredAmount
      ? t('insufficientBalanceFeeMessageWithAmounts', {
          balance: currentBalance,
          required: requiredAmount,
        })
      : t('insufficientBalanceFeeMessage');

  return (
    <AquaModalSheet
      visible={visible}
      onClose={onClose}
      title={t('insufficientBalance')}
      message={message}
      primaryButtonText={t('gotIt')}
      onPrimaryButtonPress={onClose}
      icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
      iconVariant="warning"
    />
  );
};
