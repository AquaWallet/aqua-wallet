import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../Text/AquaText';

type AquaTextVariant = (typeof AquaText)[keyof typeof AquaText];

export interface PriceWithSymbolProps {
  /** The AquaText variant used for both the number and the symbol. */
  Text: AquaTextVariant;
  text: string;
  symbol?: string;
  isSymbolLeading?: boolean;
  color?: string;
  height?: number;
  gap?: number;
}

export const PriceWithSymbol: React.FC<PriceWithSymbolProps> = ({
  Text,
  text,
  symbol,
  isSymbolLeading = true,
  color,
  height,
  gap,
}) => {
  const { theme } = useAquaTheme();
  const symbolText = symbol ? (
    <Text text={symbol} height={height} style={{ color: theme.colors.textSecondary }} />
  ) : null;

  return (
    <View style={[styles.row, { gap }]}>
      {isSymbolLeading && symbolText}
      <Text text={text} height={height} style={{ color: color ?? theme.colors.textPrimary }} />
      {!isSymbolLeading && symbolText}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
});
