import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../Text/AquaText';

export interface TransactionInfoItemProps {
  label: string;
  value: string;
  padding?: number;
  style?: ViewStyle;
}

export const TransactionInfoItem: React.FC<TransactionInfoItemProps> = ({
  label,
  value,
  padding,
  style,
}) => {
  const { theme } = useAquaTheme();

  return (
    <View style={[styles.container, padding !== undefined && { padding }, style]}>
      <AquaText.body2SemiBold text={label} color={theme.colors.textPrimary} />
      <AquaText.body1
        text={value}
        style={{
          color: theme.colors.textPrimary,
        }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
