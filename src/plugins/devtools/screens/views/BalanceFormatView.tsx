import React from 'react';
import { View, StyleSheet } from 'react-native';
import { AquaText } from '../../../../components/Text/AquaText';
import { AquaCard } from '../../../../components/Card';
import { useAquaTheme } from '../../../../theme/theme';
import type { PluginFormatAPI } from '../../../PluginContext';
import { viewStyles } from './viewStyles';

interface Props {
  lbtcBalance: number;
  format: PluginFormatAPI;
}

export const BalanceFormatView: React.FC<Props> = ({ lbtcBalance, format }) => {
  const { theme } = useAquaTheme();

  const fiatValue = format.satoshisToFiat(lbtcBalance);

  return (
    <AquaCard.surface>
      <View style={styles.container}>
        <AquaText.subtitle
          text="Balances & Format"
          style={{ color: theme.colors.textSecondary, marginBottom: 8 }}
        />
        <View style={styles.row}>
          <AquaText.body2
            text="L-BTC Balance (crypto)"
            style={{ color: theme.colors.textSecondary }}
          />
          <AquaText.body2
            text={format.cryptoSats(lbtcBalance)}
            style={{ color: theme.colors.textPrimary }}
          />
        </View>
        <View style={styles.row}>
          <AquaText.body2
            text="L-BTC Balance (fiat)"
            style={{ color: theme.colors.textSecondary }}
          />
          <AquaText.body2
            text={fiatValue !== null ? format.fiat(fiatValue) : '—'}
            style={{ color: theme.colors.textPrimary }}
          />
        </View>
        <View style={styles.row}>
          <AquaText.body2 text="1,000 sats" style={{ color: theme.colors.textSecondary }} />
          <AquaText.body2
            text={format.cryptoSats(1000)}
            style={{ color: theme.colors.textPrimary }}
          />
        </View>
        <View style={styles.row}>
          <AquaText.body2 text="100,000 sats" style={{ color: theme.colors.textSecondary }} />
          <AquaText.body2
            text={format.cryptoSats(100_000)}
            style={{ color: theme.colors.textPrimary }}
          />
        </View>
      </View>
    </AquaCard.surface>
  );
};

const styles = StyleSheet.create({
  container: { padding: 16 },
  row: viewStyles.row,
});
