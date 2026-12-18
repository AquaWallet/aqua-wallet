import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AquaTopAppBar } from '../../../components/AppBar/AquaTopAppBar';
import { useAppNavigation } from '../../../navigation';
import { useAquaTheme } from '../../../theme/theme';
import { useDevTools } from '../hooks/useDevTools';
import { WalletInfoView } from './views/WalletInfoView';
import { BalanceFormatView } from './views/BalanceFormatView';
import { InvoiceDecodeView } from './views/InvoiceDecodeView';
import { EventsView } from './views/EventsView';

export const DevToolsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const devTools = useDevTools();

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title="Dev Tools" showBackButton onBackPressed={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <WalletInfoView wallet={devTools.wallet} />
        <BalanceFormatView lbtcBalance={devTools.lbtcBalance} format={devTools.format} />
        <InvoiceDecodeView
          invoiceInput={devTools.invoiceInput}
          onChangeInvoice={devTools.setInvoiceInput}
          onDecode={devTools.decodeInvoice}
          result={devTools.decodeResult}
          format={devTools.format}
        />
        <EventsView foregroundCount={devTools.foregroundCount} />
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 40, gap: 16 },
});
