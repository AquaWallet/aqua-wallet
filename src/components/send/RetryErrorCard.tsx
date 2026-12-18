import React from 'react';
import type { ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaCard } from '../Card/AquaCard';
import { AquaListItem } from '../ListItem/AquaListItem';
import { AquaIcon } from '../Icon';

export interface RetryErrorCardProps {
  title: string;
  message?: string;
  onRetry?: () => void;
  style?: ViewStyle;
}

export const RetryErrorCard: React.FC<RetryErrorCardProps> = ({
  title,
  message,
  onRetry,
  style,
}) => {
  const { theme } = useAquaTheme();

  return (
    <AquaCard.surface borderRadius={8} elevation={0} style={style}>
      <AquaListItem
        title={title}
        subtitle={message}
        iconLeading={AquaIcon.warning({
          size: 24,
          color: theme.colors.accentDanger,
        })}
        onTap={onRetry}
        iconTrailing={
          onRetry ? AquaIcon.redo({ size: 18, color: theme.colors.accentBrand }) : undefined
        }
      />
    </AquaCard.surface>
  );
};
