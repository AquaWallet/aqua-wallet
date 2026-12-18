import React from 'react';
import { View, StyleSheet, FlatList } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaTopAppBar,
  AquaListItem,
  AquaRadio,
} from '../../components';
import { useAppNavigation } from '../../navigation';
import {
  useApp,
  useWalletSettings,
  BlockExplorers,
  WalletSettingKeys,
  useTranslation,
} from '../../services';
import type { BlockExplorer } from '../../services';

export const BlockExplorerSettingsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { currentWallet } = useApp();

  const walletId = currentWallet!.id;
  const { blockExplorer, setValue } = useWalletSettings(walletId);

  const handleSelectExplorer = async (explorer: BlockExplorer) => {
    await setValue(WalletSettingKeys.blockExplorer, explorer.id);
  };

  const renderExplorerItem = ({ item, index }: { item: BlockExplorer; index: number }) => (
    <AquaListItem
      title={item.name}
      subtitleTrailing={item.domain}
      iconTrailing={<AquaRadio isSelected={item.id === blockExplorer} size="small" />}
      onTap={() => handleSelectExplorer(item)}
      showSeparator={index < BlockExplorers.length - 1}
      backgroundColor={theme.colors.surfacePrimary}
    />
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={t('blockExplorerSettingsTitle')}
        onBackPressed={() => navigation.goBack()}
      />

      <View style={styles.mainContent}>
        <View
          style={[
            styles.listContainer,
            {
              backgroundColor: theme.colors.surfacePrimary,
              ...theme.boxShadow,
            },
          ]}
        >
          <FlatList
            data={BlockExplorers}
            renderItem={renderExplorerItem}
            keyExtractor={item => item.id}
            showsVerticalScrollIndicator={false}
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
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
  },
  listContainer: {
    borderRadius: 8,
    overflow: 'hidden',
  },
});
