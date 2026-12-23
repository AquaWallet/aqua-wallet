import React, { useCallback, useRef } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Clipboard from '@react-native-clipboard/clipboard';
import { useAquaTheme } from '../../theme/theme';
import {
  AquaTopAppBar,
  AquaText,
  AquaLink,
  AquaCard,
  AquaListItem,
  AquaSkeleton,
  useAquaToast,
} from '../../components';
import { ReceiveQRCard, ReceiveQRCardRef } from '../../components/receive/ReceiveQRCard';
import { ReceiveBottomNav } from '../../components/receive/ReceiveBottomNav';
import { ReceiveAddressErrorState } from '../../components/receive/ReceiveErrorState';
import { useAppNavigation } from '../../navigation';
import {
  useDirectPegIn,
  useUtils,
  Asset,
  AssetId,
  DisplayUnit,
  useTranslation,
} from '../../services';
import { useLaunchUrl } from '../../hooks';
import { AQUA_DIRECT_PEG_IN_URL } from '../../config/urls';

const BTC_ASSET = Asset.fromId(AssetId.BTC);

export const DirectPegInScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { format } = useUtils();
  const { showToast } = useAquaToast();
  const { t } = useTranslation();
  const { order, isLoading, error, minAmount, retry } = useDirectPegIn();
  const qrCardRef = useRef<ReceiveQRCardRef>(null);

  const pegAddress = order?.pegAddress ?? '';

  const handleCopy = useCallback(() => {
    if (!pegAddress) return;
    Clipboard.setString(pegAddress);
    showToast(t('addressCopied'));
  }, [pegAddress, showToast, t]);

  const handleCaptureQR = useCallback(
    () => (qrCardRef.current ? qrCardRef.current.capture() : Promise.resolve(null)),
    [],
  );

  const handleOpenDocs = useLaunchUrl(AQUA_DIRECT_PEG_IN_URL);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar title={t('bitcoin')} onBackPressed={() => navigation.goBack()} />
      {error ? (
        <View style={[styles.body, styles.bodyFlushBottom]}>
          <ReceiveAddressErrorState onRetry={retry} onCancel={() => navigation.popToTop()} />
        </View>
      ) : (
        <View style={styles.body}>
          <ScrollView
            style={styles.scrollView}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {isLoading ? (
              <AquaCard.surface style={styles.qrSkeletonCard}>
                <AquaSkeleton.Group>
                  <AquaSkeleton.Box width={220} height={220} borderRadius={6} />
                  <View style={styles.qrSkeletonAddress}>
                    <AquaSkeleton.Text width={220} />
                    <AquaSkeleton.Text width={140} />
                  </View>
                </AquaSkeleton.Group>
              </AquaCard.surface>
            ) : pegAddress ? (
              <ReceiveQRCard
                ref={qrCardRef}
                address={pegAddress}
                asset={BTC_ASSET}
                onPress={handleCopy}
              />
            ) : null}

            {minAmount != null && (
              <View style={styles.gap24}>
                <AquaCard.surface>
                  <AquaListItem
                    title={t('minimumAmount')}
                    subtitleTrailing={format.crypto(minAmount, BTC_ASSET, DisplayUnit.BTC, {
                      withTicker: true,
                    })}
                    backgroundColor="transparent"
                  />
                </AquaCard.surface>
              </View>
            )}

            <View style={styles.gap24}>
              <AquaText.body2Medium style={{ color: theme.colors.textTertiary }}>
                {t('directPegInDesc1')}
                <AquaLink
                  inline
                  text={t('learnMore')}
                  onPress={handleOpenDocs}
                  color={theme.colors.textTertiary}
                />
              </AquaText.body2Medium>
            </View>
          </ScrollView>

          <View style={styles.bottomNav}>
            <ReceiveBottomNav
              shareValue={pegAddress}
              onCopy={handleCopy}
              onCaptureQR={handleCaptureQR}
            />
          </View>
        </View>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  body: {
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  bodyFlushBottom: {
    paddingBottom: 0,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 10,
  },
  gap24: {
    marginTop: 24,
  },
  qrSkeletonCard: {
    padding: 24,
    alignItems: 'center',
  },
  qrSkeletonAddress: {
    marginTop: 20,
    alignItems: 'center',
    gap: 6,
  },
  bottomNav: {
    paddingTop: 28,
    paddingBottom: 8,
  },
});
