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
import { useModal } from '../../contexts';
import {
  useApp,
  useWallet,
  useWalletSettings,
  useAppSettings,
  WalletSettingKeys,
  AppSettingKeys,
  useTranslation,
} from '../../services';
import type { Region } from '../../services';
import { logger } from '../../utils/logger';

const LOG_TAG = 'SelectRegionOnboarding';

export const SelectRegionOnboardingScreen: React.FC = () => {
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.SELECT_REGION_ONBOARDING>>();
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { setCurrentModal } = useModal();
  const pendingModal = route.params?.pendingModal;
  const { currentWallet } = useApp();
  const { updateRegionAssetPreferences } = useWallet();

  const walletId = currentWallet!.id;
  const { region, setValue: setWalletSetting } = useWalletSettings(walletId);
  const { assetPreferences, setValue: setAppSetting } = useAppSettings();

  const regionRef = useRef(region);
  regionRef.current = region;

  // Always the final step of the naming flow — show the pending "wallet created/restored"
  // modal (if any) and land on Home, whether the user picked a region or skipped.
  const finishAndGoHome = useCallback(() => {
    if (pendingModal) setCurrentModal(pendingModal);
    navigation.reset({ index: 0, routes: [{ name: Routes.HOME }] });
  }, [pendingModal, setCurrentModal, navigation]);

  const handleSelectRegion = useCallback(
    async (selectedRegion: Region) => {
      const previousRegion = regionRef.current;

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

      finishAndGoHome();
    },
    [
      setWalletSetting,
      setAppSetting,
      assetPreferences,
      updateRegionAssetPreferences,
      finishAndGoHome,
    ],
  );

  const renderItemTrailing = useCallback(
    (_item: Region) => <AquaIcon.chevronForward size={20} color={theme.colors.textSecondary} />,
    [theme.colors.textSecondary],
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
          selectedIso={region}
        />
      </View>

      <View style={styles.skipContainer}>
        <AquaButton.secondary text={t('skip')} onPress={finishAndGoHome} />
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
