import React from 'react';
import type { TextStyle } from 'react-native';
import { useAquaTheme, AquaAddressTypography } from '../../theme/theme';
import { AquaAddressText } from '../Address/AquaAddressText';
import { AquaIcon } from '../Icon';
import { AquaListItem } from '../ListItem/AquaListItem';
import { AquaText } from '../Text/AquaText';
import { useTranslation } from '../../services';

export const TransactionCopyIcon: React.FC = () => {
  const { theme } = useAquaTheme();
  return <AquaIcon.copy size={18} color={theme.colors.textSecondary} />;
};

interface TransactionCopyableIdRowProps {
  title: string;
  id: string;
  onCopy?: () => void;
  contentStyle?: TextStyle;
  showSeparator?: boolean;
  showCopy?: boolean;
}

export const TransactionCopyableIdRow: React.FC<TransactionCopyableIdRowProps> = ({
  title,
  id,
  onCopy,
  contentStyle,
  showSeparator,
  showCopy = true,
}) => {
  const { theme } = useAquaTheme();

  return (
    <AquaListItem
      title={title}
      contentWidget={
        <AquaText.body2Medium
          text={id}
          style={{
            ...AquaAddressTypography.body2,
            color: theme.colors.textSecondary,
            ...contentStyle,
          }}
        />
      }
      iconTrailing={showCopy ? <TransactionCopyIcon /> : undefined}
      showSeparator={showSeparator}
      onTap={onCopy}
    />
  );
};

interface TransactionDepositAddressRowProps {
  address: string;
  onCopy: (address: string) => void;
  title?: string;
}

export const TransactionDepositAddressRow: React.FC<TransactionDepositAddressRowProps> = ({
  address,
  onCopy,
  title,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  return (
    <AquaListItem
      title={title ?? t('depositAddress')}
      contentWidget={
        <AquaAddressText address={address} color={theme.colors.textSecondary} shouldWrap />
      }
      iconTrailing={<TransactionCopyIcon />}
      onTap={() => onCopy(address)}
    />
  );
};

interface TransactionProviderRowProps {
  provider: string;
  onViewOrder?: () => void;
}

export const TransactionProviderRow: React.FC<TransactionProviderRowProps> = ({
  provider,
  onViewOrder,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  return (
    <AquaListItem
      title={t('provider')}
      subtitleTrailing={provider}
      iconTrailing={
        onViewOrder ? (
          <AquaIcon.externalLink size={18} color={theme.colors.textSecondary} />
        ) : undefined
      }
      onTap={onViewOrder}
    />
  );
};

interface TransactionSupportRowProps {
  provider?: string;
  onPress: () => void;
}

export const TransactionSupportRow: React.FC<TransactionSupportRowProps> = ({
  provider,
  onPress,
}) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();

  return (
    <AquaListItem
      title={
        provider
          ? t('swapTransactionDetailsContactProviderSupport', { provider })
          : t('commonContactSupport')
      }
      titleColor={theme.colors.accentBrand}
      iconTrailing={<AquaIcon.externalLink size={18} color={theme.colors.textSecondary} />}
      onTap={onPress}
    />
  );
};
