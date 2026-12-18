import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaIcon } from '../Icon';
import { TransactionType } from '../../services/transactions/types';

export interface AquaTransactionIconProps {
  type: TransactionType;
  size?: number;
  isFailed?: boolean;
  icon?: React.ReactNode;
}

export const AquaTransactionIcon: React.FC<AquaTransactionIconProps> = ({
  type,
  size = 40,
  isFailed = false,
  icon,
}) => {
  const { theme } = useAquaTheme();

  const isReceive = type === TransactionType.RECEIVE;

  const containerBackground = isReceive
    ? theme.colors.accentSuccessTransparent
    : theme.colors.surfaceSecondary;

  const containerBorder = isReceive
    ? theme.colors.accentSuccessTransparent
    : theme.colors.surfaceBorderSecondary;

  const renderIcon = () => {
    const iconSize = 18;
    const receiveColor = theme.colors.accentSuccess;
    const defaultColor = theme.colors.textSecondary;

    switch (type) {
      case TransactionType.SEND:
        return AquaIcon.arrowUpRight({ size: iconSize, color: defaultColor });
      case TransactionType.RECEIVE:
        return AquaIcon.arrowDownLeft({ size: iconSize, color: receiveColor });
      case TransactionType.SWAP:
        return AquaIcon.swapDirection({ size: iconSize, color: defaultColor });
    }
    // Default for other transaction types (FEE, PEG)
    return AquaIcon.arrowUpRight({ size: iconSize, color: defaultColor });
  };

  return (
    <View style={{ width: size, height: size }}>
      <View
        style={[
          styles.container,
          {
            backgroundColor: containerBackground,
            borderColor: containerBorder,
            width: size,
            height: size,
            borderRadius: size / 2,
          },
        ]}
      >
        {icon ?? renderIcon()}
      </View>
      {isFailed && (
        <View style={[styles.failedBadge, { backgroundColor: theme.colors.accentDanger }]}>
          {AquaIcon.warningNoCircle({ size: 16, color: theme.colors.textInverse })}
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 11,
  },
  failedBadge: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
