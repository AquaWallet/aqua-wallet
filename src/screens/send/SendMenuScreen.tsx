import React, { useCallback } from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { AquaText } from '../../components/Text/AquaText';
import { AquaTopAppBar } from '../../components/AppBar/AquaTopAppBar';
import { AquaAssetSelector } from '../../components/AssetSelector';
import { useAppNavigation, Routes } from '../../navigation';
import { useMenuAssets, AssetMenuType, AssetId, Asset, useTranslation } from '../../services';

export const SendMenuScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const { t } = useTranslation();
  const navigation = useAppNavigation();
  const { sendAssets } = useMenuAssets();

  const handleAssetSelected = useCallback(
    (asset: Asset | null) => {
      // Skip navigation for USDt parent (it's expandable, not navigable)
      if (asset && asset.id !== AssetId.USDT_TETHER) {
        navigation.navigate(Routes.SEND_ASSET, { assetId: asset.id });
      }
    },
    [navigation],
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['bottom', 'left', 'right']}
    >
      <AquaTopAppBar
        title={t('send')}
        showBackButton={true}
        onBackPressed={() => navigation.goBack()}
      />

      <View style={styles.bodyContainer}>
        {sendAssets.size === 0 ? (
          <View style={styles.emptyState}>
            <AquaText.body1
              text={t('sendMenuNoAssets')}
              style={{ color: theme.colors.textSecondary, textAlign: 'center' }}
            />
          </View>
        ) : (
          <AquaAssetSelector
            type={AssetMenuType.SEND}
            assets={sendAssets}
            onAssetSelected={handleAssetSelected}
          />
        )}
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  bodyContainer: {
    flex: 1,
    padding: 16,
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
    paddingHorizontal: 32,
  },
});
