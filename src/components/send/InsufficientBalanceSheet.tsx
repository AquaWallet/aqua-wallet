import React from 'react';
import { AquaModalSheet } from '../Modal/AquaModalSheet';
import { AquaIcon } from '../Icon/AquaIcon';
import { useAquaTheme } from '../../theme/theme';
import { useTranslation } from '../../services';

interface NetworkFeeShortfall {
  shortOf?: 'networkFee';
  currentBalance?: string;
  requiredAmount?: string;
}

interface TransactionShortfall {
  shortOf: 'transaction';
  onGoBack: () => void;
}

export type InsufficientBalanceSheetProps = {
  visible: boolean;
  onClose: () => void;
  onHidden?: () => void;
} & (NetworkFeeShortfall | TransactionShortfall);

export const InsufficientBalanceSheet: React.FC<InsufficientBalanceSheetProps> = props => {
  const { visible, onClose, onHidden } = props;
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  const getContent = () => {
    if (props.shortOf === 'transaction') {
      return {
        message: t('insufficientBalanceAdjustAmountMessage'),
        buttonText: t('goBack'),
        onButtonPress: props.onGoBack,
      };
    }
    const { currentBalance, requiredAmount } = props;
    return {
      message:
        currentBalance && requiredAmount
          ? t('insufficientBalanceFeeMessageWithAmounts', {
              balance: currentBalance,
              required: requiredAmount,
            })
          : t('insufficientBalanceFeeMessage'),
      buttonText: t('gotIt'),
      onButtonPress: onClose,
    };
  };
  const content = getContent();

  return (
    <AquaModalSheet
      visible={visible}
      onClose={onClose}
      onHidden={onHidden}
      title={t('insufficientBalance')}
      message={content.message}
      primaryButtonText={content.buttonText}
      onPrimaryButtonPress={content.onButtonPress}
      icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
      iconVariant="warning"
    />
  );
};
