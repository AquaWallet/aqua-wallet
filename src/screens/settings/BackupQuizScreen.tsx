/**
 * Asks the user to confirm 4 words from their seed phrase by picking the
 * correct word from 3 options at each of 4 positions. On success, the wallet
 * is marked as backed up via wallet_settings.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useAquaTheme } from '../../theme/theme';
import { spacing } from '../../theme/spacing';
import { AquaFigureSets } from '../../theme/typography';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaTopAppBar,
  AquaText,
  AquaButton,
  AquaModalSheet,
  AquaIcon,
  AquaSkeleton,
} from '../../components';
import { useAppNavigation, Routes, type RootStackParamList } from '../../navigation';
import {
  useApp,
  useWallet,
  useWalletSettings,
  WalletSettingKeys,
  useTranslation,
  useSecureScreen,
} from '../../services';
import { useAfterHidden } from '../../hooks';
import {
  loadQuizForWallet,
  validateQuiz,
  BACKUP_QUIZ_QUESTION_COUNT,
  BACKUP_QUIZ_OPTIONS_PER_QUESTION,
  type QuizChallenge,
} from '../../services/backup';
import { useAppSheets } from '../../contexts';
import { logger } from '../../utils/logger';

const LOG_TAG = 'BackupQuizScreen';

type BackupQuizRouteProp = RouteProp<RootStackParamList, typeof Routes.WALLET_BACKUP_CONFIRMATION>;

type BackupQuizShellProps = {
  backgroundColor: string;
  title: string;
  onBack: () => void;
  children: React.ReactNode;
};

const BackupQuizShell: React.FC<BackupQuizShellProps> = ({
  backgroundColor,
  title,
  onBack,
  children,
}) => (
  <SafeAreaView style={[styles.container, { backgroundColor }]} edges={['left', 'right', 'bottom']}>
    <AquaTopAppBar title={title} onBackPressed={onBack} />
    {children}
  </SafeAreaView>
);

export const BackupQuizScreen: React.FC = () => {
  useSecureScreen();
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const route = useRoute<BackupQuizRouteProp>();
  const { currentWallet } = useApp();
  const { getMnemonic } = useWallet();

  const targetWalletId = route.params?.walletId ?? currentWallet?.id;
  const { setValue } = useWalletSettings(targetWalletId ?? '');
  const { show } = useAppSheets();
  const [isQuizFailedVisible, setIsQuizFailedVisible] = useState(false);
  const { afterHidden, onHidden: handleQuizFailedHidden } = useAfterHidden();

  const [challenge, setChallenge] = useState<QuizChallenge | null>(null);
  const [selections, setSelections] = useState<(number | null)[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const applyChallenge = useCallback((generated: QuizChallenge) => {
    setChallenge(generated);
    setSelections(new Array(generated.questions.length).fill(null));
  }, []);

  const loadQuiz = useCallback(
    async (walletId: string): Promise<QuizChallenge | null> => {
      try {
        const generated = await loadQuizForWallet(walletId, getMnemonic);
        if (!generated) {
          logger.error(LOG_TAG, 'Invalid mnemonic loaded for quiz');
        }
        return generated;
      } catch (error) {
        logger.error(LOG_TAG, 'Failed to load mnemonic', error);
        return null;
      }
    },
    [getMnemonic],
  );

  useEffect(() => {
    let cancelled = false;

    const init = async () => {
      if (!targetWalletId) {
        if (!cancelled) setIsLoading(false);
        return;
      }
      const generated = await loadQuiz(targetWalletId);
      if (cancelled) return;
      if (generated) {
        applyChallenge(generated);
      }
      if (!cancelled) setIsLoading(false);
    };

    init();

    return () => {
      cancelled = true;
      setChallenge(null);
      setSelections([]);
    };
  }, [targetWalletId, loadQuiz, applyChallenge]);

  const allSelected =
    challenge !== null &&
    selections.length === challenge.questions.length &&
    selections.every((s): s is number => s !== null);

  const exitBackupFlow = () => {
    navigation.popToTop();
  };

  const handleSelect = (questionIndex: number, optionIndex: number) => {
    setSelections(prev => {
      const next = [...prev];
      next[questionIndex] = optionIndex;
      return next;
    });
  };

  const handleConfirm = async () => {
    if (!challenge || !currentWallet?.id || !allSelected || isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    try {
      const isCorrect = validateQuiz(challenge, selections as number[]);
      if (!isCorrect) {
        setIsQuizFailedVisible(true);
        return;
      }
      await setValue(WalletSettingKeys.isBackedUp, 'true');
      show({ type: 'backupVerified' }, { after: exitBackupFlow });
    } catch (error) {
      logger.error(LOG_TAG, 'Failed to confirm backup', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleTryAgain = async () => {
    setIsQuizFailedVisible(false);
    if (!targetWalletId) return;

    const generated = await loadQuiz(targetWalletId);
    if (generated) {
      applyChallenge(generated);
    }
  };

  const handleErrorBackupLater = () => {
    afterHidden(exitBackupFlow);
    setIsQuizFailedVisible(false);
  };

  const shellProps = {
    backgroundColor: theme.colors.surfaceBackground,
    title: t('backupConfirmationTitle'),
    onBack: () => navigation.goBack(),
  };

  if (isLoading) {
    return (
      <BackupQuizShell {...shellProps}>
        <AquaSkeleton.Group>
          <View style={styles.scrollContent}>
            {Array.from({ length: BACKUP_QUIZ_QUESTION_COUNT }).map((_, qIndex) => (
              <View key={qIndex} style={styles.questionBlock}>
                <AquaSkeleton.Text width={140} />
                <View style={styles.optionsRow}>
                  {Array.from({ length: BACKUP_QUIZ_OPTIONS_PER_QUESTION }).map((__, oIndex) => (
                    <View key={oIndex} style={{ flex: 1 }}>
                      <AquaSkeleton.Box
                        width="100%"
                        height={styles.option.height}
                        borderRadius={styles.option.borderRadius}
                      />
                    </View>
                  ))}
                </View>
              </View>
            ))}
          </View>
        </AquaSkeleton.Group>
      </BackupQuizShell>
    );
  }

  if (!challenge) {
    return (
      <BackupQuizShell {...shellProps}>
        <View style={styles.loadingContainer}>
          <AquaText.body1
            text={t('backupQuizUnableToLoadSeedPhrase')}
            style={{ color: theme.colors.textSecondary }}
          />
        </View>
      </BackupQuizShell>
    );
  }

  return (
    <BackupQuizShell {...shellProps}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {challenge.questions.map((question, qIndex) => (
          <View key={qIndex} style={styles.questionBlock}>
            <AquaText.body1SemiBold
              text={t('backupConfirmationSelect', { position: question.position })}
              style={{ color: theme.colors.textPrimary, fontVariant: AquaFigureSets.proportional }}
            />
            <View style={styles.optionsRow}>
              {question.options.map((option, oIndex) => {
                const isSelected = selections[qIndex] === oIndex;
                return (
                  <QuizOption
                    key={oIndex}
                    label={option}
                    selected={isSelected}
                    onPress={() => handleSelect(qIndex, oIndex)}
                  />
                );
              })}
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={[styles.ctaContainer, { backgroundColor: theme.colors.glassBackground }]}>
        <AquaButton.primary
          text={t('backupConfirmationTitle')}
          onPress={handleConfirm}
          disabled={!allSelected || isSubmitting}
          isLoading={isSubmitting}
        />
        <View style={styles.ctaSpacing} />
        <AquaButton.secondary text={t('backupLater')} onPress={exitBackupFlow} />
      </View>

      <AquaModalSheet
        visible={isQuizFailedVisible}
        onClose={() => setIsQuizFailedVisible(false)}
        onHidden={handleQuizFailedHidden}
        title={t('backupIncorrectWordsTitle')}
        message={t('backupIncorrectWordsDescription')}
        primaryButtonText={t('tryAgain')}
        onPrimaryButtonPress={handleTryAgain}
        secondaryButtonText={t('backupLater')}
        onSecondaryButtonPress={handleErrorBackupLater}
        icon={<AquaIcon.warning color={theme.colors.textInverse} size={24} />}
        iconVariant="warning"
      />
    </BackupQuizShell>
  );
};

interface QuizOptionProps {
  label: string;
  selected: boolean;
  onPress: () => void;
}

const QuizOption: React.FC<QuizOptionProps> = ({ label, selected, onPress }) => {
  const { theme } = useAquaTheme();
  const backgroundColor = selected ? theme.colors.accentBrand : theme.colors.accentBrandTransparent;
  const textColor = selected ? theme.colors.textInverse : theme.colors.accentBrand;

  return (
    <TouchableOpacity
      style={[styles.option, { backgroundColor }]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <AquaText.body2SemiBold text={label} style={{ color: textColor }} maxLines={1} />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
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
  questionBlock: {
    gap: 16,
  },
  optionsRow: {
    flexDirection: 'row',
    gap: 16,
  },
  option: {
    flex: 1,
    height: 34,
    borderRadius: spacing.s,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  ctaContainer: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  ctaSpacing: {
    height: 16,
  },
});
