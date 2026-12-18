import React from 'react';
import { ViewStyle } from 'react-native';
import { AquaChip } from '../Chip/Chip';
import { useTranslation } from '../../services';

export interface SendMaxButtonProps {
  onPress?: () => void;
  text?: string;
  disabled?: boolean;
  style?: ViewStyle;
}

export const SendMaxButton: React.FC<SendMaxButtonProps> = ({ onPress, text, disabled, style }) => {
  const { t } = useTranslation();
  return (
    <AquaChip.accent
      label={text ?? t('maxAmount')}
      onTap={onPress}
      disabled={disabled}
      style={style}
    />
  );
};
