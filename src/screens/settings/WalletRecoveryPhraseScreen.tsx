import React, { useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useAquaTheme } from '../../theme/theme';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaTopAppBar,
  AquaButton,
  AquaCard,
  SeedListItem,
  SEED_LIST_EDGE_ROW_PADDING,
  AquaSkeleton,
  AquaText,
} from '../../components';
import { useAppNavigation, Routes, type RootStackParamList } from '../../navigation';
import { useApp, useWallet, useTranslation, useSecureScreen } from '../../services';
import { logger } from '../../utils/logger';

const LOG_TAG = 'WalletRecoveryPhrase';
const SKELETON_ROW_COUNT = 12;

type WalletRecoveryPhraseRouteProp = RouteProp<
  RootStackParamList,
  typeof Routes.WALLET_RECOVERY_PHRASE
>;

export const WalletRecoveryPhraseScreen: React.FC = () => {
  useSecureScreen();
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const route = useRoute<WalletRecoveryPhraseRouteProp>();
  const { isOnboarding, walletId: paramWalletId } = route.params;
  const { currentWallet } = useApp();
  const { getMnemonic } = useWallet();

  const targetWalletId = paramWalletId ?? currentWallet?.id;

  const [words, setWords] = useState<string[]>([]);
  const [isHidden, setIsHidden] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const loadMnemonic = async () => {
      if (!targetWalletId) {
        if (!cancelled) setIsLoading(false);
        return;
      }

      try {
        const mnemonicWords = await getMnemonic(targetWalletId);
        if (!cancelled && mnemonicWords) {
          setWords(mnemonicWords);
        }
      } catch (error) {
        if (!cancelled) logger.error(LOG_TAG, 'Failed to load mnemonic', error);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    loadMnemonic();

    return () => {
      cancelled = true;
      setWords([]); // Clear sensitive data on unmount
    };
  }, [targetWalletId, getMnemonic]);

  const handleToggleVisibility = () => {
    setIsHidden(!isHidden);
  };

  const handleContinueToQuiz = () => {
    navigation.replace(Routes.WALLET_BACKUP_CONFIRMATION, { walletId: paramWalletId });
  };

  if (isLoading) {
    return (
      <SafeAreaView
        style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
        edges={['left', 'right', 'bottom']}
      >
        <AquaTopAppBar title={t('seedPhraseTitle')} onBackPressed={() => navigation.goBack()} />
        <View style={styles.scrollContent}>
          <AquaSkeleton.Group>
            <AquaCard.surface style={styles.cardContainer}>
              {Array.from({ length: SKELETON_ROW_COUNT }).map((_, index) => (
                <React.Fragment key={index}>
                  <View
                    style={[
                      styles.skeletonRow,
                      index === 0 && styles.skeletonFirstRow,
                      index === SKELETON_ROW_COUNT - 1 && styles.skeletonLastRow,
                    ]}
                  >
                    <View style={styles.skeletonIndex}>
                      <AquaText.body2Medium
                        text={String(index + 1)}
                        color={theme.colors.textTertiary}
                        maxLines={1}
                      />
                    </View>
                    <AquaSkeleton.Text width={100} />
                  </View>
                  {index < SKELETON_ROW_COUNT - 1 && (
                    <View
                      style={[
                        styles.separator,
                        { backgroundColor: theme.colors.surfaceBackground },
                      ]}
                    />
                  )}
                </React.Fragment>
              ))}
            </AquaCard.surface>
          </AquaSkeleton.Group>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title={t('seedPhraseTitle')} onBackPressed={() => navigation.goBack()} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <AquaCard.surface style={styles.cardContainer}>
          {words.map((word, index) => (
            <React.Fragment key={index}>
              <SeedListItem
                index={index + 1}
                word={isHidden ? '****' : word}
                isFirst={index === 0}
                isLast={index === words.length - 1}
              />
              {index < words.length - 1 && (
                <View
                  style={[styles.separator, { backgroundColor: theme.colors.surfaceBackground }]}
                />
              )}
            </React.Fragment>
          ))}
        </AquaCard.surface>
      </ScrollView>

      <View style={[styles.ctaContainer, { backgroundColor: theme.colors.glassBackground }]}>
        {isOnboarding ? (
          <AquaButton.primary text={t('continueLabel')} onPress={handleContinueToQuiz} />
        ) : (
          <AquaButton.secondary
            text={isHidden ? t('showSeedPhrase') : t('hideSeedPhrase')}
            onPress={handleToggleVisibility}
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
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
  },
  cardContainer: {
    borderRadius: 8,
    overflow: 'hidden',
  },
  separator: {
    height: 1,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 16,
  },
  skeletonFirstRow: {
    paddingTop: SEED_LIST_EDGE_ROW_PADDING,
  },
  skeletonLastRow: {
    paddingBottom: SEED_LIST_EDGE_ROW_PADDING,
  },
  skeletonIndex: {
    minWidth: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaContainer: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
});
