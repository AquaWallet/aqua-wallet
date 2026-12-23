import React, { useCallback, useRef } from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAquaTheme } from '../../theme/theme';
import { AquaParagraphLineHeight } from '../../theme/typography';
import { AquaTopAppBar, AquaText, AquaButton, AquaIcon, RegionSearchList } from '../../components';
import { useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import { Routes, useAppNavigation } from '../../navigation';
import type { RootStackParamList } from '../../navigation/types';
import { useAppSheets } from '../../contexts';
import {
  useApp,
  useWallet,
  useWalletSettings,
  useAppSettings,
  WalletSettingKeys,
  AppSettingKeys,
  useTranslation,
  getCountryReferenceCurrency,
  deviceCountry,
} from '../../services';
import type { Region } from '../../services';
import { logger } from '../../utils/logger';

const LOG_TAG = 'SelectRegionOnboarding';

export const SelectRegionOnboardingScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.SELECT_REGION_ONBOARDING>>();
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { show } = useAppSheets();
  const { pendingSheet } = route.params;
  const { currentWallet } = useApp();
  const { updateRegionAssetPreferences } = useWallet();

  const walletId = currentWallet!.id;
  const {
    region,
    referenceCurrency,
    setValue: setWalletSetting,
    setReferenceCurrency,
  } = useWalletSettings(walletId);
  const { assetPreferences, setValue: setAppSetting } = useAppSettings();

  const suggestedIso = region ?? deviceCountry();

  const regionRef = useRef(region);
  regionRef.current = region;
  const isFinishingRef = useRef(false);

  // The last step of the naming flow, whether the user picked a region or skipped.
  const finishAndGoHome = useCallback(() => {
    show(pendingSheet, {
      after: () => navigation.reset({ index: 0, routes: [{ name: Routes.HOME }] }),
    });
  }, [pendingSheet, show, navigation]);

  const handleSelectRegion = useCallback(
    async (selectedRegion: Region) => {
      if (isFinishingRef.current) return;
      isFinishingRef.current = true;
      const previousRegion = regionRef.current;

      try {
        await setWalletSetting(WalletSettingKeys.region, selectedRegion.iso);
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to save the region', error);
        isFinishingRef.current = false;
        return;
      }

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

      const regionCurrency = getCountryReferenceCurrency(selectedRegion.iso);
      if (regionCurrency && regionCurrency.currency !== referenceCurrency) {
        try {
          await setReferenceCurrency(regionCurrency.currency, regionCurrency.source);
        } catch (error) {
          logger.error(LOG_TAG, 'Failed to set the region currency', error);
        }
      }

      finishAndGoHome();
    },
    [
      referenceCurrency,
      setReferenceCurrency,
      setWalletSetting,
      setAppSetting,
      assetPreferences,
      updateRegionAssetPreferences,
      finishAndGoHome,
    ],
  );

  const handleSkip = () => {
    if (isFinishingRef.current) return;
    isFinishingRef.current = true;
    finishAndGoHome();
  };

  const renderItemTrailing = useCallback(
    (item: Region) =>
      item.iso === suggestedIso ? (
        <AquaIcon.check size={20} color={theme.colors.accentBrand} />
      ) : (
        <AquaIcon.chevronForward size={20} color={theme.colors.textSecondary} />
      ),
    [suggestedIso, theme.colors.accentBrand, theme.colors.textSecondary],
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar showCloseButton={false} onBackPressed={() => navigation.goBack()} />

      <View style={styles.header}>
        <AquaText.h3SemiBold text={t('regionSettingsSelectTitle')} />
        <AquaText.body1
          text={t('regionOnboardingSubtitle')}
          color={theme.colors.textSecondary}
          style={styles.subtitleLineHeight}
        />
      </View>
      {/*
       * Explicit spacer instead of gap on the content View: RegionSearchList returns a Fragment,
       * and Fragment children don't participate in their parent's gap in React Native.
       */}
      <View style={styles.headerSpacer} />

      <View style={styles.content}>
        <RegionSearchList
          onSelectRegion={handleSelectRegion}
          renderItemTrailing={renderItemTrailing}
          selectedIso={suggestedIso}
          pinnedIso={suggestedIso}
        />
      </View>

      <View style={styles.skipContainer}>
        <AquaButton.secondary text={t('skip')} onPress={handleSkip} />
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
    gap: 24,
  },
  header: {
    gap: 16,
    paddingHorizontal: 16,
  },
  subtitleLineHeight: {
    lineHeight: AquaParagraphLineHeight.body1,
  },
  headerSpacer: {
    height: 19,
  },
  skipContainer: {
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
});
