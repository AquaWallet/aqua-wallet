import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useAquaTheme } from '../../theme/theme';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaQrCard,
  AquaSkeleton,
  AquaText,
  AquaTopAppBar,
} from '../../components';
import { Routes, useAppNavigation, type RootStackParamList } from '../../navigation';
import { useWallet, useTranslation, useSecureScreen } from '../../services';
import { encodeCompactSeedQr } from '../../services/mnemonic/seedQr';
import { logger } from '../../utils/logger';

const LOG_TAG = 'WalletRecoveryQrScreen';

type WalletRecoveryQrRouteProp = RouteProp<RootStackParamList, typeof Routes.WALLET_RECOVERY_QR>;

export const WalletRecoveryQrScreen: React.FC = () => {
  useSecureScreen();
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const route = useRoute<WalletRecoveryQrRouteProp>();
  const { getMnemonic } = useWallet();

  const targetWalletId = route.params.walletId;

  const [qrCode, setQrCode] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      if (!targetWalletId) {
        if (!cancelled) setIsLoading(false);
        return;
      }

      try {
        const words = await getMnemonic(targetWalletId);
        if (!cancelled && words) {
          const encoded = encodeCompactSeedQr(words);
          setQrCode(encoded);
        }
      } catch (error) {
        if (!cancelled) logger.error(LOG_TAG, 'Failed to load mnemonic', error);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    load();

    return () => {
      cancelled = true;
      setQrCode(null);
    };
  }, [targetWalletId, getMnemonic]);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title={t('seedQrScreenTitle')} onBackPressed={() => navigation.goBack()} />

      <View style={styles.content}>
        <AquaText.h4 text={t('seedQrScreenHeading')} style={styles.title} />
        <AquaText.body1
          text={t('seedQrScreenSubtitle')}
          color={theme.colors.textSecondary}
          style={styles.subtitle}
        />

        <View style={styles.qrArea}>
          {isLoading ? (
            <AquaSkeleton.Box width={268} height={316} borderRadius={12} />
          ) : qrCode ? (
            <AquaQrCard value={qrCode} hideText />
          ) : null}
        </View>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
  },
  title: {
    marginBottom: 18,
    letterSpacing: 1,
    lineHeight: 28,
  },
  subtitle: {
    marginBottom: 32,
    letterSpacing: 0.15,
    lineHeight: 20,
  },
  qrArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
});
