import React, { useCallback, useRef, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { AquaParagraphLineHeight } from '../../theme/typography';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaTopAppBar,
  AquaRadio,
  AquaText,
  RegionSearchList,
} from '../../components';
import { useAppNavigation } from '../../navigation';
import {
  useApp,
  useWallet,
  useWalletSettings,
  useAppSettings,
  WalletSettingKeys,
  AppSettingKeys,
  useTranslation,
} from '../../services';
import { useReturnTo } from '../../hooks';
import type { Region } from '../../services';
import { logger } from '../../utils/logger';

const LOG_TAG = 'RegionSettings';

export const RegionSettingsScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { hasReturnTo, completeAndReturn } = useReturnTo();
  const { currentWallet } = useApp();
  const { updateRegionAssetPreferences } = useWallet();

  const walletId = currentWallet!.id;
  const { region, setValue: setWalletSetting } = useWalletSettings(walletId);
  const { assetPreferences, setValue: setAppSetting } = useAppSettings();

  const [isForcedSelection] = useState(() => hasReturnTo && !region);
  const regionRef = useRef(region);
  regionRef.current = region;

  // Stable handler - doesn't change when region changes
  const handleSelectRegion = useCallback(
    async (selectedRegion: Region) => {
      const close = () => (hasReturnTo ? completeAndReturn() : navigation.goBack());
      const previousRegion = regionRef.current;
      if (selectedRegion.iso === previousRegion) {
        close();
        return;
      }

      await setWalletSetting(WalletSettingKeys.region, selectedRegion.iso);

      const updatedPrefs = updateRegionAssetPreferences(
        previousRegion,
        selectedRegion.iso,
        assetPreferences,
      );
      if (updatedPrefs) {
        try {
          await setAppSetting(AppSettingKeys.assetPreferences, JSON.stringify(updatedPrefs));
          logger.log(LOG_TAG, 'Updated asset preferences for region change');
        } catch (error) {
          logger.error(LOG_TAG, 'Failed to update asset preferences', error);
        }
      }

      close();
    },
    [
      setWalletSetting,
      setAppSetting,
      assetPreferences,
      hasReturnTo,
      completeAndReturn,
      navigation,
      updateRegionAssetPreferences,
    ],
  );

  const renderItemTrailing = useCallback(
    (item: Region) => <AquaRadio isSelected={item.iso === region} size="small" />,
    [region],
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right']}
    >
      <AquaTopAppBar
        title={
          isForcedSelection ? undefined : hasReturnTo ? t('regionSettingsSelectTitle') : t('region')
        }
        showBackButton={isForcedSelection || !hasReturnTo}
        onBackPressed={() => navigation.goBack()}
      />

      {isForcedSelection && (
        <View style={styles.forcedHeader}>
          <AquaText.h3SemiBold text={t('regionSettingsSelectTitle')} />
          <AquaText.body1
            text={t('regionOnboardingSubtitle')}
            color={theme.colors.textSecondary}
            style={styles.subtitleLineHeight}
          />
        </View>
      )}

      <View style={[styles.mainContent, isForcedSelection && styles.mainContentBelowHeader]}>
        <RegionSearchList
          onSelectRegion={handleSelectRegion}
          renderItemTrailing={renderItemTrailing}
          selectedIso={region}
          listContentStyle={{ paddingBottom: insets.bottom }}
        />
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
    gap: 24,
  },
  mainContentBelowHeader: {
    paddingTop: 24,
  },
  forcedHeader: {
    gap: 16,
    paddingHorizontal: 16,
  },
  subtitleLineHeight: {
    lineHeight: AquaParagraphLineHeight.body1,
  },
});
