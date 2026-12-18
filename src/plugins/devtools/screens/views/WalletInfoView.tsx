import React from 'react';
import { View, StyleSheet } from 'react-native';
import { AquaText } from '../../../../components/Text/AquaText';
import { AquaCard } from '../../../../components/Card';
import { useAquaTheme } from '../../../../theme/theme';
import type { PluginWalletInfo } from '../../../PluginContext';
import { viewStyles } from './viewStyles';

interface Props {
  wallet: PluginWalletInfo | null;
}

export const WalletInfoView: React.FC<Props> = ({ wallet }) => {
  const { theme } = useAquaTheme();

  return (
    <AquaCard.surface>
      <View style={styles.container}>
        <AquaText.subtitle
          text="Wallet"
          style={{ color: theme.colors.textSecondary, marginBottom: 8 }}
        />
        <View style={styles.row}>
          <AquaText.body2 text="Wallet ID" style={{ color: theme.colors.textSecondary }} />
          <AquaText.body2 text={wallet?.id ?? '—'} style={{ color: theme.colors.textPrimary }} />
        </View>
        <View style={styles.row}>
          <AquaText.body2 text="Status" style={{ color: theme.colors.textSecondary }} />
          <AquaText.body2
            text={wallet ? 'Connected' : 'Not connected'}
            style={{ color: wallet ? theme.colors.accentSuccess : theme.colors.textSecondary }}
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
