import React from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaListItem,
  AquaRadio,
  AquaTopAppBar,
} from '../../components';
import { useAppNavigation, Routes } from '../../navigation';
import { useApp, useWalletSettings, formatSourceName, useTranslation } from '../../services';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';

export const PriceSourceScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.PRICE_SOURCE>>();
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { currentWallet } = useApp();

  const { currencyCode, sources } = route.params;

  const walletId = currentWallet!.id;
  const { referenceCurrency, priceSource, setReferenceCurrency } = useWalletSettings(walletId);

  const selectedSource = referenceCurrency === currencyCode ? priceSource : null;

  const handleSourceSelect = async (source: string) => {
    await setReferenceCurrency(currencyCode, source);
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={t('currencyPriceSource', { currency: currencyCode })}
        onBackPressed={() => navigation.goBack()}
      />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.listContainer,
            {
              backgroundColor: theme.colors.surfacePrimary,
              ...theme.boxShadow,
            },
          ]}
        >
          {sources.map((source: string, index: number) => (
            <AquaListItem
              key={source}
              title={formatSourceName(source)}
              iconTrailing={<AquaRadio isSelected={source === selectedSource} size="small" />}
              onTap={() => handleSourceSelect(source)}
              showSeparator={index < sources.length - 1}
            />
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
  },
  listContainer: {
    borderRadius: 8,
    overflow: 'hidden',
  },
});
