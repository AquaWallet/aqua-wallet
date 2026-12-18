import React, { useCallback, useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { RootStackParamList } from '../../navigation/types';
import { Routes } from '../../navigation/types';
import { useAppNavigation, popToScreen } from '../../navigation';
import { useAquaTheme } from '../../theme/theme';
import { AquaTopAppBar } from '../../components/AppBar/AquaTopAppBar';
import { AquaModalSheet } from '../../components/Modal/AquaModalSheet';
import { AquaIcon } from '../../components/Icon';
import { AquaText } from '../../components/Text/AquaText';
import { AquaAssetSelector } from '../../components/AssetSelector';
import {
  useMenuAssets,
  AssetMenuType,
  type AssetUiModel,
  useOneTimePopup,
  AppSettingKeys,
  AssetId,
  Asset,
  useLightningAddress,
  useTranslation,
} from '../../services';
import { useLaunchUrl } from '../../hooks';
import { AQUA_LIGHTNING_RECEIVE_URL, AQUA_USDT_RECEIVE_URL } from '../../config/urls';

export const ReceiveMenuScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.RECEIVE_MENU>>();
  const { filterAssetId, networkSelectorMode } = route.params || {};
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { receiveAssets } = useMenuAssets();
  const lnAddress = useLightningAddress();

  const openLightningUrl = useLaunchUrl(AQUA_LIGHTNING_RECEIVE_URL);
  const lightningWarning = useOneTimePopup({
    settingKey: AppSettingKeys.lightningWarningDisplayed,
    onSecondaryAction: openLightningUrl,
  });

  const openAltUsdtUrl = useLaunchUrl(AQUA_USDT_RECEIVE_URL);
  const altUsdtWarning = useOneTimePopup({
    settingKey: AppSettingKeys.altUsdtWarningDisplayed,
    onSecondaryAction: openAltUsdtUrl,
  });

  const screenTitle = filterAssetId ? t('network') : t('receive');

  const filteredAssets = useMemo(() => {
    if (!filterAssetId) {
      return receiveAssets;
    }

    const result = new Map<AssetUiModel, AssetUiModel[]>();
    const filterAsset = Asset.fromId(filterAssetId);

    for (const [parent, children] of receiveAssets.entries()) {
      const parentId = parent.asset.id;
      const parentAsset = parent.asset;
      let shouldInclude = false;

      if (filterAsset.isAnyUsdt()) {
        shouldInclude = parentId === AssetId.USDT_TETHER || parentAsset.isAnyUsdt();
      } else if (filterAsset.isLBTC()) {
        shouldInclude = parentAsset.isLBTC() || parentAsset.isLightning();
      } else if (filterAsset.isBTC()) {
        shouldInclude = parentAsset.isBTC();
      } else {
        shouldInclude = parentId === filterAssetId;
      }

      if (shouldInclude) {
        if (children.length > 0) {
          for (const child of children) {
            result.set(child, []);
          }
        } else {
          result.set(parent, []);
        }
      }
    }

    return result;
  }, [receiveAssets, filterAssetId]);

  const navigateToReceiveAsset = useCallback(
    (assetId: AssetId) => {
      if (networkSelectorMode) {
        navigation.dispatch(popToScreen(Routes.RECEIVE_ASSET, { assetId }));
        return;
      }
      const selectedAsset = Asset.fromId(assetId);
      if (selectedAsset.isLightning()) {
        if (lnAddress?.isActive) {
          navigation.navigate(Routes.RECEIVE_ASSET, { assetId });
        } else {
          navigation.navigate(Routes.RECEIVE_AMOUNT, { assetId });
        }
      } else {
        // Alt-USDt: useCrossChainReceive handles provider resolution and
        // redirects to amount screen internally when Changelly needs amount
        navigation.navigate(Routes.RECEIVE_ASSET, { assetId });
      }
    },
    [navigation, networkSelectorMode],
  );

  const handleAssetSelected = useCallback(
    (asset: Asset | null) => {
      // Skip navigation for USDt parent (it's expandable, not navigable)
      if (!asset || asset.id === AssetId.USDT_TETHER) {
        return;
      }

      if (asset.isLightning()) {
        lightningWarning.check(() => navigateToReceiveAsset(asset.id));
        return;
      }

      if (asset.isAltUsdt()) {
        altUsdtWarning.check(() => navigateToReceiveAsset(asset.id));
        return;
      }

      navigateToReceiveAsset(asset.id);
    },
    [lightningWarning, altUsdtWarning, navigateToReceiveAsset],
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title={screenTitle} onBackPressed={() => navigation.goBack()} />

      <View style={styles.bodyContainer}>
        {filteredAssets.size === 0 ? (
          <View style={styles.emptyState}>
            <AquaText.body1
              text={filterAssetId ? t('receiveMenuNoNetworks') : t('receiveMenuNoAssets')}
              style={{ color: theme.colors.textSecondary, textAlign: 'center' }}
            />
          </View>
        ) : (
          <AquaAssetSelector
            type={AssetMenuType.RECEIVE}
            assets={filteredAssets}
            onAssetSelected={handleAssetSelected}
          />
        )}
      </View>

      <AquaModalSheet
        visible={lightningWarning.visible}
        onClose={lightningWarning.onClose}
        title={t('lightningWillBeSwapped')}
        message={t('lightningAutoSwapToLUsdtDescription')}
        primaryButtonText={t('commonGotIt')}
        onPrimaryButtonPress={lightningWarning.onConfirm}
        secondaryButtonText={t('learnMore')}
        onSecondaryButtonPress={lightningWarning.onSecondaryAction}
        icon={<AquaIcon.swap size={24} color={theme.colors.textInverse} />}
        iconVariant="info"
      />

      <AquaModalSheet
        visible={altUsdtWarning.visible}
        onClose={altUsdtWarning.onClose}
        title={t('usdtWillBeSwapped')}
        message={t('receiveAltUsdtSwapWarning')}
        primaryButtonText={t('commonGotIt')}
        onPrimaryButtonPress={altUsdtWarning.onConfirm}
        secondaryButtonText={t('learnMore')}
        onSecondaryButtonPress={altUsdtWarning.onSecondaryAction}
        icon={<AquaIcon.swap size={24} color={theme.colors.textInverse} />}
        iconVariant="info"
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  bodyContainer: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 24,
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
    paddingHorizontal: 32,
  },
});
