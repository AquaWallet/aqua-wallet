import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AQUA_TOP_APP_BAR_CONTENT_TOP, AquaText, AquaTopAppBar } from '../../components';
import { VIEWFINDER_MARGIN } from '../../components/QrScanner';
import {
  CameraUnavailableCard,
  EmbeddedQrScanner,
} from '../../components/QrScanner/EmbeddedQrScanner';
import { useQrCamera } from '../../components/QrScanner/useQrCamera';
import { useIsAppLocked } from '../../contexts';
import { Routes, useAppNavigation } from '../../navigation';
import {
  QrScannerInvalidSamRockLinkException,
  useErrorMessage,
  useTranslation,
} from '../../services';
import { parseSamRockLink } from '../../services/samrock/samRockLink';
import { useAquaTheme } from '../../theme/theme';
import { AquaParagraphLineHeight } from '../../theme/typography';
import { logger } from '../../utils/logger';

const LOG_TAG = 'BtcPayServerScreen';
const CONTENT_PADDING = 16;

export const BtcPayServerScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { formatError } = useErrorMessage();
  const isAppLocked = useIsAppLocked();
  const [isAlertOpen, setIsAlertOpen] = useState(false);

  // handleCode is declared below because it needs releaseScan from this hook; the arrow
  // defers the lookup until a code is actually scanned.
  const camera = useQrCamera({
    onCode: value => handleCode(value),
    enabled: !isAlertOpen && !isAppLocked,
  });

  const alertAndResume = (message: string) => {
    setIsAlertOpen(true);
    Alert.alert(t('scanQrCodeValidationAlertTitle'), message, [
      {
        text: t('ok'),
        onPress: () => {
          setIsAlertOpen(false);
          camera.releaseScan();
        },
      },
    ]);
  };

  const handleCode = (value: string) => {
    logger.log(LOG_TAG, `QR detected (${value.length} chars)`);
    const result = parseSamRockLink(value);

    switch (result.kind) {
      case 'ok':
        logger.log(LOG_TAG, `SamRock link accepted, rails=${result.request.rails.join(',')}`);
        navigation.replace(Routes.SAM_ROCK, { request: result.request });
        return;
      case 'invalid':
        logger.warn(LOG_TAG, `SamRock link rejected: ${result.reason}`);
        alertAndResume(formatError(new QrScannerInvalidSamRockLinkException(result.reason)));
        return;
      case 'notSamRock':
        logger.warn(LOG_TAG, 'Scanned code is not a SamRock link');
        alertAndResume(t('btcPayServerNotSetupCode'));
        return;
      default: {
        const _exhaustive: never = result;
        return _exhaustive;
      }
    }
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar showCloseButton={false} onBackPressed={() => navigation.goBack()} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View>
          <AquaText.h4SemiBold
            text={t('btcPayServerScanTitle')}
            style={{ color: theme.colors.textPrimary }}
          />
          <View style={styles.descriptionSpacing} />
          <AquaText.body1
            text={t('btcPayServerScanDescription')}
            style={{
              color: theme.colors.textSecondary,
              lineHeight: AquaParagraphLineHeight.body1,
            }}
          />
        </View>

        <View style={styles.scannerInset}>
          <EmbeddedQrScanner
            camera={camera}
            renderUnavailable={reason => <CameraUnavailableCard reason={reason} />}
          />
        </View>
      </ScrollView>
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
    paddingHorizontal: CONTENT_PADDING,
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
    paddingBottom: 24,
    gap: 24,
  },
  descriptionSpacing: {
    height: 16,
  },
  scannerInset: {
    paddingHorizontal: VIEWFINDER_MARGIN - CONTENT_PADDING,
  },
});
