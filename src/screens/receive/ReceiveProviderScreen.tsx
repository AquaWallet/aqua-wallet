import React from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { AQUA_TOP_APP_BAR_CONTENT_TOP, AquaListItem, AquaTopAppBar } from '../../components';
import {
  SWAP_PROVIDER_LOGOS,
  type CrossChainServiceType,
} from '../../components/swap/providerLogos';
import { useAppNavigation, Routes } from '../../navigation';
import type { RootStackParamList } from '../../navigation/types';
import { useTranslation } from '../../services';
import type { ServiceType } from '../../services/swap/types';

export const ReceiveProviderScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.RECEIVE_PROVIDER>>();
  const { rows, onSelect } = route.params;
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();

  const handleSelect = (serviceType: ServiceType) => {
    onSelect(serviceType);
    navigation.goBack();
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={t('provider')}
        showCloseButton={false}
        onBackPressed={() => navigation.goBack()}
      />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.listContainer, { backgroundColor: theme.colors.surfacePrimary }]}>
          {rows.map((row, index) => {
            const ProviderLogo = SWAP_PROVIDER_LOGOS[row.serviceType as CrossChainServiceType];
            return (
              <AquaListItem
                key={row.serviceType}
                title={row.name}
                subtitle={row.range}
                subtitleTrailing={row.fee || undefined}
                iconLeading={<ProviderLogo size={40} />}
                onTap={() => handleSelect(row.serviceType)}
                showSeparator={index < rows.length - 1}
              />
            );
          })}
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
    padding: spacing.m1,
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
  },
  listContainer: {
    borderRadius: spacing.s,
    overflow: 'hidden',
  },
});
