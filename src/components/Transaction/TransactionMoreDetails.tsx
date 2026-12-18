import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { useTranslation } from '../../services';
import { AquaDivider } from '../Divider/AquaDivider';
import { AquaIcon } from '../Icon/AquaIcon';
import { AquaListItem } from '../ListItem/AquaListItem';

interface TransactionMoreDetailsProps {
  children: React.ReactNode;
}

export const TransactionMoreDetails: React.FC<TransactionMoreDetailsProps> = ({ children }) => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const [isExpanded, setIsExpanded] = useState(false);
  const Chevron = isExpanded ? AquaIcon.chevronUp : AquaIcon.chevronDown;

  return (
    <View>
      <AquaDivider />
      <AquaListItem
        title={t('transactionDetailsMoreDetails')}
        backgroundColor="transparent"
        iconTrailing={<Chevron size={18} color={theme.colors.textSecondary} />}
        onTap={() => setIsExpanded(!isExpanded)}
        accessibilityState={{ expanded: isExpanded }}
      />
      {isExpanded && <View style={styles.content}>{children}</View>}
    </View>
  );
};

const styles = StyleSheet.create({
  content: {
    marginTop: spacing.xxxs,
    gap: spacing.m1,
  },
});
