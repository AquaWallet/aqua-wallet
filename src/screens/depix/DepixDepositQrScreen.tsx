import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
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
import { useDepix } from '../../services/depix';
import { useErrorMessage, useUtils, useTranslation } from '../../services';
import { CurrencyCode } from '../../services/utils/types';
import {
  DEPOSIT_STATUS_POLL_MS,
  getDepositStatusLabel,
  isDepositCredited,
  isDepositPendingUserAction,
  shouldPollDepositStatus,
  type EulenDepositStatus,
} from '../../services/depix/types';
import { pollRetryDelayMs } from '../../services/depix/kycPolicy';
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
  const { formatError } = useErrorMessage();
  const { t } = useTranslation();
  const { getDeposit, getDepositStatus, readQuote } = useDepix();
  const route = useRoute<RouteProp<RootStackParamList, typeof Routes.DEPIX_QR>>();
  const { depositId } = route.params;

  const [qrCopyPaste, setQrCopyPaste] = useState(route.params.qrCopyPaste ?? '');
  const [amountBrlCents, setAmountBrlCents] = useState(route.params.amountBrlCents);
  const [netAmountBrlCents, setNetAmountBrlCents] = useState(route.params.netAmountBrlCents);
  const [feeBrlCents, setFeeBrlCents] = useState(route.params.feeBrlCents);
  const [status, setStatus] = useState<EulenDepositStatus | null>(route.params.status ?? null);
  const [blockchainTxId, setBlockchainTxId] = useState<string | undefined>();
  const [statusError, setStatusError] = useState<string | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [shareSheetVisible, setShareSheetVisible] = useState(false);
  const qrCardRef = useRef<AquaQrCardRef>(null);
  const qrRef = useRef(qrCopyPaste);
  qrRef.current = qrCopyPaste;

  const [quoteAttempt, setQuoteAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void readQuote(depositId)
      .then(quote => {
        if (cancelled || !quote) return;
        setQuoteError(null);
        setNetAmountBrlCents(current => current ?? quote.netAmountBrlCents);
        setFeeBrlCents(current => current ?? quote.extraChargesBrlCents);
        setAmountBrlCents(current => current ?? quote.grossAmountBrlCents);
      })
      .catch(error => {
        if (cancelled) return;
        logger.error(LOG_TAG, 'Failed to read the stored quote', error);
        setQuoteError(formatError(error));
      });
    return () => {
      cancelled = true;
    };
  }, [depositId, formatError, quoteAttempt, readQuote]);

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    let runAgain = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const applyRow = async () => {
      const row = await getDeposit(depositId);
      if (cancelled || !row) return row;
      if (row.qrCopyPaste) setQrCopyPaste(row.qrCopyPaste);
      setAmountBrlCents(row.amountBrlCents);
      setBlockchainTxId(row.blockchainTxId || undefined);
      return row;
    };

    const pull = async () => {
      if (cancelled) return;
      if (inFlight) {
        runAgain = true;
        return;
      }
      inFlight = true;
      runAgain = false;
      if (timer) clearTimeout(timer);
      try {
        const result = await getDepositStatus(depositId);
        if (cancelled) return;
        setStatus(result.status);
        setStatusError(null);
        if (result.status === 'depix_sent' || result.status === 'refunded' || !qrRef.current) {
          const row = await applyRow();
          if (!cancelled && result.status === 'depix_sent' && !row?.blockchainTxId) {
            timer = setTimeout(() => void applyRow(), DEPOSIT_STATUS_POLL_MS);
          }
        }
        if (!cancelled && shouldPollDepositStatus(result.status)) {
          timer = setTimeout(() => void pull(), DEPOSIT_STATUS_POLL_MS);
        }
      } catch (error) {
        if (cancelled) return;
        logger.error(LOG_TAG, 'Failed to refresh deposit status', error);
        setStatusError(formatError(error));
        const delay = pollRetryDelayMs(error, DEPOSIT_STATUS_POLL_MS);
        if (delay !== null) timer = setTimeout(() => void pull(), delay);
      } finally {
        inFlight = false;
        if (runAgain && !cancelled) {
          runAgain = false;
          void pull();
        }
      }
    };

    void pull();
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active' || cancelled) return;
      if (inFlight) {
        runAgain = true;
        return;
      }
      if (timer) clearTimeout(timer);
      void pull();
    });

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      subscription.remove();
    };
  }, [depositId, formatError, getDeposit, getDepositStatus]);

  const handleCopy = useCallback(() => {
    if (!qrCopyPaste) return;
    Clipboard.setString(qrCopyPaste);
    showToast(t('depixPixCodeCopied'));
  }, [qrCopyPaste, showToast, t]);

  const handleCopyTx = useCallback(() => {
    if (!blockchainTxId) return;
    Clipboard.setString(blockchainTxId);
    showToast(t('swapOrderDetailCopied', { label: t('depixBlockchainTxId') }));
  }, [blockchainTxId, showToast, t]);

  const handleCaptureQr = useCallback(async () => {
    return qrCardRef.current?.capture() ?? null;
  }, []);

  const showPixCode = status !== null && isDepositPendingUserAction(status) && qrCopyPaste !== '';
  const instruction = showPixCode
    ? t('depixScanOrPasteInstruction')
    : status !== null && isDepositCredited(status)
    ? t('depixDepositSentDetail')
    : status === 'approved'
    ? t('depixDepositApprovedDetail')
    : status === 'refunded'
    ? t('refunded')
    : null;

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['bottom']}
    >
      <AquaTopAppBar
        title={t('depixGetDepixTitle')}
        showBackButton
        onBackPressed={() => navigation.goBack()}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {quoteError ? (
          <TouchableOpacity onPress={() => setQuoteAttempt(attempt => attempt + 1)}>
            <AquaText.body2Medium
              text={quoteError}
              style={{ color: theme.colors.accentDanger, textAlign: 'center' }}
            />
          </TouchableOpacity>
        ) : (
          <AquaText.body2Medium
            text={statusError ?? instruction ?? ''}
            style={{
              color: statusError ? theme.colors.accentDanger : theme.colors.textTertiary,
              textAlign: 'center',
            }}
          />
        )}
        {status !== null && (
          <AquaText.body1SemiBold
            text={getDepositStatusLabel(status)}
            textAlign="center"
            color={theme.colors.textPrimary}
          />
        )}

        {showPixCode && (
          <AquaQrCard
            ref={qrCardRef}
            value={qrCopyPaste}
            displayText={truncateAtGov(qrCopyPaste)}
            assetId={AssetId.DEPIX}
            onPress={handleCopy}
            shouldWrap
            style={styles.qrCard}
          />
        )}

        {amountBrlCents !== undefined && (
          <AquaCard.surface elevation={4} borderRadius={8}>
            <AquaListItem
              title={t('amount')}
              titleTrailing={format.fiat(amountBrlCents / 100, CurrencyCode.BRL)}
              iconLeading={<AquaIcon.infoCircle color={theme.colors.textSecondary} size={20} />}
            />
          </AquaCard.surface>
        )}

        {feeBrlCents !== undefined && (
          <AquaCard.surface elevation={4} borderRadius={8}>
            <AquaListItem
              title={t('depixEulenProcessingFee')}
              titleTrailing={format.fiat(feeBrlCents / 100, CurrencyCode.BRL)}
              titleTrailingColor={theme.colors.textSecondary}
            />
          </AquaCard.surface>
        )}

        {netAmountBrlCents !== undefined && (
          <AquaCard.surface elevation={4} borderRadius={8}>
            <AquaListItem
              title={t('depixYouReceive')}
              titleTrailing={format.fiat(netAmountBrlCents / 100, CurrencyCode.BRL)}
              titleTrailingColor={theme.colors.textSecondary}
            />
          </AquaCard.surface>
        )}

        {blockchainTxId ? (
          <AquaCard.surface elevation={4} borderRadius={8}>
            <AquaListItem
              title={t('depixBlockchainTxId')}
              subtitle={blockchainTxId}
              subtitleMaxLines={2}
              onTap={handleCopyTx}
            />
          </AquaCard.surface>
        ) : null}
      </ScrollView>

      {showPixCode && (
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
      )}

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
