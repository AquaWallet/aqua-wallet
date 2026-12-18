import React, { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute, RouteProp } from '@react-navigation/native';
import Clipboard from '@react-native-clipboard/clipboard';
import { AquaTopAppBar, AquaCard, AquaListItem, AquaQrCard, useAquaToast } from '../../components';
import type { AquaQrCardRef } from '../../components';
import { AquaText } from '../../components/Text/AquaText';
import { AquaIcon } from '../../components/Icon/AquaIcon';
import { ShareBottomSheet } from '../../components/receive/ShareBottomSheet';
import { useAquaTheme } from '../../theme/theme';
import { useAppNavigation, Routes } from '../../navigation';
import type { RootStackParamList } from '../../navigation/types';
import { AssetId } from '../../services/wallet/types';
import { useUtils, useTranslation } from '../../services';
import { CurrencyCode } from '../../services/utils/types';
import { logger } from '../../utils/logger';

const LOG_TAG = 'DepixDepositQrScreen';

// PIX payloads contain a `.gov` URL (e.g. `br.gov.bcb.pix`). Show only up to
// that point so the card is readable; the full string is used for copy/QR.
function truncateAtGov(payload: string): string {
  const idx = payload.indexOf('.gov');
  return idx !== -1 ? payload.substring(0, idx + 4) : payload;
}

export const DepixDepositQrScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { showToast } = useAquaToast();
  const { format } = useUtils();
  const { t } = useTranslation();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.DEPIX_QR>>();
  const { qrCopyPaste, amountBrlCents, feeBrlCents } = route.params;
  const displayPayload = truncateAtGov(qrCopyPaste);

  const qrCardRef = useRef<AquaQrCardRef>(null);
  const [shareSheetVisible, setShareSheetVisible] = useState(false);

  const handleCopy = useCallback(() => {
    Clipboard.setString(qrCopyPaste);
    showToast(t('depixPixCodeCopied'));
    logger.log(LOG_TAG, 'PIX payload copied to clipboard');
  }, [qrCopyPaste, showToast, t]);

  const handleCaptureQr = useCallback(async () => {
    return qrCardRef.current?.capture() ?? null;
  }, []);

  const handleBack = useCallback(() => {
    navigation.goBack();
  }, [navigation]);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['bottom']}
    >
      <AquaTopAppBar title={t('depixGetDepixTitle')} showBackButton onBackPressed={handleBack} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <AquaText.body2Medium
          text={t('depixScanOrPasteInstruction')}
          style={{ color: theme.colors.textTertiary, textAlign: 'center' }}
        />

        <AquaQrCard
          ref={qrCardRef}
          value={qrCopyPaste}
          displayText={displayPayload}
          assetId={AssetId.DEPIX}
          onPress={handleCopy}
          shouldWrap
          style={styles.qrCard}
        />

        <AquaCard.surface elevation={4} borderRadius={8}>
          <AquaListItem
            title={t('amount')}
            titleTrailing={format.fiat(amountBrlCents / 100, CurrencyCode.BRL)}
            iconLeading={<AquaIcon.infoCircle color={theme.colors.textSecondary} size={20} />}
          />
        </AquaCard.surface>

        <AquaCard.surface elevation={4} borderRadius={8}>
          <AquaListItem
            title={t('depixSwapServiceFee')}
            titleTrailing="—"
            titleTrailingColor={theme.colors.textSecondary}
          />
        </AquaCard.surface>

        <AquaCard.surface elevation={4} borderRadius={8}>
          <AquaListItem
            title={t('depixEulenProcessingFee')}
            titleTrailing={
              feeBrlCents !== undefined ? format.fiat(feeBrlCents / 100, CurrencyCode.BRL) : '—'
            }
            titleTrailingColor={theme.colors.textSecondary}
          />
        </AquaCard.surface>
      </ScrollView>

      <View style={[styles.actionBar, { borderTopColor: theme.colors.surfaceBorderPrimary }]}>
        <TouchableOpacity style={styles.actionButton} onPress={() => setShareSheetVisible(true)}>
          <AquaIcon.share color={theme.colors.textSecondary} size={24} />
          <AquaText.caption2SemiBold
            text={t('share')}
            style={{ color: theme.colors.textPrimary, marginTop: 4 }}
          />
        </TouchableOpacity>
        <TouchableOpacity style={styles.actionButton} onPress={handleCopy}>
          <AquaIcon.copy color={theme.colors.textSecondary} size={24} />
          <AquaText.caption2SemiBold
            text={t('receiveAssetScreenCopyAddressButton')}
            style={{ color: theme.colors.textPrimary, marginTop: 4 }}
          />
        </TouchableOpacity>
      </View>

      <ShareBottomSheet
        visible={shareSheetVisible}
        onClose={() => setShareSheetVisible(false)}
        shareValue={qrCopyPaste}
        onCaptureQR={handleCaptureQr}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 8,
  },
  qrCard: {
    alignSelf: 'stretch',
  },
  actionBar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  actionButton: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 2,
  },
});
