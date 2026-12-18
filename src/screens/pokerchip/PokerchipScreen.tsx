import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AquaListItem, AquaTopAppBar } from '../../components';
import { AquaIcon } from '../../components/Icon';
import { Routes, useAppNavigation } from '../../navigation';
import { useTranslation } from '../../services';
import { useAquaTheme } from '../../theme/theme';

export const PokerchipScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title={t('bitcoinChip')} onBackPressed={() => navigation.goBack()} />

      <View style={styles.mainContent}>
        <View
          style={[
            styles.listContainer,
            { backgroundColor: theme.colors.surfacePrimary, ...theme.boxShadow },
          ]}
        >
          <AquaListItem
            title={t('scanBitcoinChip')}
            subtitle={t('bitcoinChipScanBitcoinChipSubtitle')}
            subtitleColor={theme.colors.textSecondary}
            iconLeading={<AquaIcon.pokerChip size={24} color={theme.colors.textSecondary} />}
            iconTrailing={<AquaIcon.chevronForward size={18} color={theme.colors.textSecondary} />}
            backgroundColor={theme.colors.surfacePrimary}
            onTap={() => navigation.navigate(Routes.QR_SCANNER, { source: 'chip' })}
          />
        </View>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  mainContent: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  listContainer: {
    borderRadius: 8,
    overflow: 'hidden',
  },
});
