import React from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useAquaTheme } from '../../theme/theme';
import { AquaParagraphLineHeight } from '../../theme/typography';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaTopAppBar,
  AquaText,
  AquaButton,
  AquaCard,
  AquaListItem,
  AquaIcon,
} from '../../components';
import { useAppNavigation, Routes, type RootStackParamList } from '../../navigation';
import { useAuthGuard, useTranslation } from '../../services';

type SeedPhraseWarningRouteProp = RouteProp<
  RootStackParamList,
  typeof Routes.WALLET_PHRASE_WARNING
>;

export const SeedPhraseWarningScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const route = useRoute<SeedPhraseWarningRouteProp>();
  const { isOnboarding, walletId } = route.params;
  const { withAuth } = useAuthGuard();

  const handleShowSeedPhrase = () => {
    withAuth(() => navigation.navigate(Routes.WALLET_RECOVERY_PHRASE, { isOnboarding, walletId }));
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title="" onBackPressed={() => navigation.goBack()} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.textSection}>
          <AquaText.h4SemiBold
            text={isOnboarding ? t('backupSeedPhrase') : t('seedPhraseTitle')}
            style={{ color: theme.colors.textPrimary }}
          />
          <View style={styles.descriptionSpacing} />
          <AquaText.body1
            text={t('backupRecoveryPhraseSubtitle')}
            style={{
              color: theme.colors.textSecondary,
              lineHeight: AquaParagraphLineHeight.body1,
            }}
          />
        </View>

        <AquaCard.surface style={styles.cardContainer}>
          <AquaListItem
            title={t('warningPhraseScreenFirstCardTitle')}
            subtitle={t('warningPhraseScreenFirstCardText')}
            iconLeading={<AquaIcon.house color={theme.colors.textSecondary} />}
            backgroundColor={theme.colors.surfacePrimary}
            showSeparator
          />

          <AquaListItem
            title={t('warningPhraseScreenSecondCardTitle')}
            subtitle={t('warningPhraseScreenSecondCardText')}
            iconLeading={<AquaIcon.danger color={theme.colors.textSecondary} />}
            backgroundColor={theme.colors.surfacePrimary}
            showSeparator
          />

          <AquaListItem
            title={t('verify')}
            subtitle={t('warningPhraseScreenThirdCardText')}
            iconLeading={<AquaIcon.shield color={theme.colors.textSecondary} />}
            backgroundColor={theme.colors.surfacePrimary}
          />
        </AquaCard.surface>
      </ScrollView>

      <View style={[styles.ctaContainer, { backgroundColor: theme.colors.glassBackground }]}>
        <AquaButton.primary text={t('showSeedPhrase')} onPress={handleShowSeedPhrase} />
      </View>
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
    paddingHorizontal: 16,
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
    paddingBottom: 24,
    gap: 24,
  },
  textSection: {
    gap: 0,
  },
  descriptionSpacing: {
    height: 16,
  },
  cardContainer: {
    borderRadius: 8,
    overflow: 'hidden',
  },
  ctaContainer: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
});
