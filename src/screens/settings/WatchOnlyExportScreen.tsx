import React, { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Clipboard from '@react-native-clipboard/clipboard';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import {
  AQUA_TOP_APP_BAR_CONTENT_TOP,
  AquaChip,
  AquaQrCard,
  AquaSegmentedControl,
  AquaSkeleton,
  AquaText,
  AquaTopAppBar,
} from '../../components';
import type { AquaQrCardRef } from '../../components/QrCode';
import { ReceiveBottomNav } from '../../components/receive/ReceiveBottomNav';
import { useAquaToast } from '../../components/Toast/AquaToastProvider';
import { useAppNavigation } from '../../navigation';
import { useWatchOnlyExport, type WatchOnlyNetwork } from '../../services';
import { AssetId, useTranslation } from '../../services';
import { useAquaTheme } from '../../theme/theme';
import { logger } from '../../utils/logger';

const LOG_TAG = 'WatchOnlyExportScreen';

const HAPTIC_OPTIONS = {
  enableVibrateFallback: true,
  ignoreAndroidSystemSettings: false,
};

const NETWORK_ASSET_IDS: Record<WatchOnlyNetwork, AssetId> = {
  bitcoin: AssetId.BTC,
  liquid: AssetId.LBTC,
};

export const WatchOnlyExportScreen: React.FC = () => {
  const { theme } = useAquaTheme();
  const navigation = useAppNavigation();
  const { t } = useTranslation();
  const { showToast } = useAquaToast();
  const { bitcoin, liquid, isLoading, error } = useWatchOnlyExport();
  const [activeTab, setActiveTab] = useState<WatchOnlyNetwork>('bitcoin');
  const cardRef = useRef<AquaQrCardRef>(null);

  const tabOptions: Array<{ value: WatchOnlyNetwork; label: string }> = [
    { value: 'bitcoin', label: t('bitcoin') },
    { value: 'liquid', label: t('liquid') },
  ];
  const chipLabels: Record<WatchOnlyNetwork, string> = {
    bitcoin: t('watchOnlyExportBitcoinChipLabel'),
    liquid: t('watchOnlyExportLiquidChipLabel'),
  };

  const activeData = activeTab === 'bitcoin' ? bitcoin : liquid;

  const handleTabChange = useCallback((next: WatchOnlyNetwork) => {
    logger.debug(LOG_TAG, 'Tab switched', { to: next });
    setActiveTab(next);
  }, []);

  const handleCopy = useCallback(() => {
    if (!activeData) {
      logger.warn(LOG_TAG, 'Copy pressed with no data', { network: activeTab });
      return;
    }
    Clipboard.setString(activeData);
    ReactNativeHapticFeedback.trigger('notificationSuccess', HAPTIC_OPTIONS);
    showToast(t('copiedToClipboard'));
    logger.info(LOG_TAG, 'Copy pressed', {
      network: activeTab,
      dataLength: activeData.length,
    });
  }, [activeData, activeTab, showToast]);

  const handleCaptureQR = useCallback(async () => {
    if (!cardRef.current) return null;
    return cardRef.current.capture();
  }, []);

  const renderContent = () => {
    if (isLoading) {
      return (
        <View
          style={[
            styles.skeletonCard,
            { backgroundColor: theme.colors.surfacePrimary, ...theme.boxShadow },
          ]}
        >
          <AquaSkeleton.Group>
            <AquaSkeleton.Box width={160} height={24} borderRadius={12} />
            <AquaSkeleton.Box width={220} height={220} borderRadius={6} />
            <AquaSkeleton.Text lines={2} width={240} />
          </AquaSkeleton.Group>
        </View>
      );
    }

    if (error) {
      return <StateMessage title={t('watchOnlyExportFailedToLoad')} subtitle={error.message} />;
    }

    if (!activeData) {
      return (
        <StateMessage
          title={t('watchOnlyExportDataUnavailable')}
          subtitle={
            activeTab === 'bitcoin'
              ? t('watchOnlyExportBitcoinUnavailable')
              : t('watchOnlyExportLiquidUnavailable')
          }
        />
      );
    }

    return (
      <AquaQrCard
        ref={cardRef}
        value={activeData}
        assetId={NETWORK_ASSET_IDS[activeTab]}
        onPress={handleCopy}
        shouldWrap={true}
        chip={<AquaChip.accent label={chipLabels[activeTab]} compact />}
      />
    );
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.colors.surfaceBackground }]}
      edges={['left', 'right', 'bottom']}
    >
      <AquaTopAppBar
        title={t('watchOnlyExportScreenTitle')}
        onBackPressed={() => navigation.goBack()}
      />

      <View style={styles.tabsContainer}>
        <AquaSegmentedControl
          options={tabOptions}
          selected={activeTab}
          onChange={handleTabChange}
        />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {renderContent()}
      </ScrollView>

      <View style={styles.footer}>
        <ReceiveBottomNav
          shareValue={activeData ?? ''}
          onCopy={handleCopy}
          onCaptureQR={handleCaptureQR}
        />
      </View>
    </SafeAreaView>
  );
};

const StateMessage: React.FC<{ title: string; subtitle: string }> = ({ title, subtitle }) => {
  const { theme } = useAquaTheme();
  return (
    <View style={styles.stateContainer}>
      <AquaText.body1
        text={title}
        style={{ color: theme.colors.textPrimary, textAlign: 'center' }}
      />
      <AquaText.body2
        text={subtitle}
        style={{ color: theme.colors.textSecondary, textAlign: 'center' }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  tabsContainer: {
    paddingHorizontal: 16,
    paddingTop: AQUA_TOP_APP_BAR_CONTENT_TOP,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 24,
    paddingBottom: 24,
    alignItems: 'center',
    gap: 24,
  },
  skeletonCard: {
    width: '100%',
    borderRadius: 8,
    paddingVertical: 24,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 16,
  },
  stateContainer: {
    width: '100%',
    paddingVertical: 48,
    paddingHorizontal: 24,
    alignItems: 'center',
    gap: 8,
  },
  footer: {
    paddingTop: 28,
    paddingBottom: 8,
  },
});
