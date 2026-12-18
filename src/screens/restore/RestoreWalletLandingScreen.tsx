import type { RouteProp } from '@react-navigation/native';
import { useRoute } from '@react-navigation/native';
import React, { useCallback } from 'react';
import { View, StyleSheet, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AquaText, AquaButton, AquaIcon, AquaTopAppBar, AquaRingedIcon } from '../../components';

import { useAppNavigation, Routes } from '../../navigation';
import { useNavigationBarColor } from '../../hooks';
import type { RootStackParamList } from '../../navigation/types';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { AquaParagraphLineHeight } from '../../theme/typography';
import { useApp, useTranslation } from '../../services';

export const RestoreWalletLandingScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { currentWallet } = useApp();
  const hasExistingWallet = currentWallet !== null;
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.WALLET_RESTORE>>();
  const { returnTo, returnParams } = route.params ?? {};

  useNavigationBarColor(theme.colors.surfaceBackground, theme.type === 'light' ? 'dark' : 'light');

  const handleBack = useCallback(() => navigation.goBack(), [navigation]);
  const handleStart = useCallback(
    () => navigation.navigate(Routes.WALLET_RESTORE_INPUT, { returnTo, returnParams }),
    [navigation, returnTo, returnParams],
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}>
      <StatusBar barStyle={theme.type === 'light' ? 'dark-content' : 'light-content'} />
      <AquaTopAppBar
        showBackButton
        onBackPressed={handleBack}
        showCloseButton={hasExistingWallet}
      />

      <SafeAreaView style={styles.content} edges={['bottom']}>
        <View style={styles.centerContent}>
          <AquaRingedIcon
            icon={<AquaIcon.wallet size={24} color={theme.colors.textTertiary} />}
            variant="normal"
          />

          <View style={styles.gap24} />

          <AquaText.h4Medium text={t('restoreWallet')} textAlign="center" />

          <View style={styles.gap8} />

          <AquaText.body1
            text={t('restorePromptSubtitle')}
            color={theme.colors.textSecondary}
            textAlign="center"
            style={{ lineHeight: AquaParagraphLineHeight.body1 }}
          />
        </View>

        <View style={styles.bottomSection}>
          <AquaButton.primary
            text={t('restorePromptButton')}
            onPress={handleStart}
            style={styles.fullWidth}
          />
        </View>
      </SafeAreaView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: spacing.m1,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  centerContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: spacing.xl1,
  },
  gap24: {
    height: 24,
  },
  gap8: {
    height: 8,
  },
  bottomSection: {
    width: '100%',
    paddingBottom: 11,
  },
  fullWidth: {
    width: '100%',
  },
});
